"""Lifts — a live status board over the 28 lift assets (group='lift') plus a breakdown
('lift down') event log. A lift is 'down' while an open/overlapping breakdown event covers
now; otherwise 'working'. Status is derived from events (no separate manual snapshot), so the
exec dashboard, the status board and the downtime log all agree. Breakdown events are stored
on a reading template (form='lift_breakdown') so they reuse the capture/submit path."""
import re
from datetime import datetime, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm.attributes import flag_modified

from app.auth.deps import require_electricity_view, require_softservice_fill
from app.db.session import tenant_session
from app.models import Asset, Location, Reading, ReadingTemplate, ReadingTemplateItem
from app.schemas.lifts import (
    LiftCounts, LiftDownEvent, LiftsStatusOut, LiftStatusRow,
)

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
GROUP = "lift"
FORM = "lift_breakdown"


def _kind(name: str) -> str:
    return "service" if "service" in (name or "").lower() else "passenger"


def _position(name: str) -> str | None:
    m = re.search(r"\(([^)]+)\)", name or "")
    if m:
        return m.group(1).strip()
    m = re.match(r"\s*([A-Za-z0-9]+\s*Block)", name or "")
    if m:
        return m.group(1).strip()
    return None


def _parse_dt(s) -> datetime | None:
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(str(s))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _common_location(db) -> UUID | None:
    """The location existing MEP event templates hang off (reuse Power Failure's), else any."""
    loc = db.scalar(
        select(ReadingTemplateItem.location_id)
        .join(ReadingTemplate, ReadingTemplate.id == ReadingTemplateItem.template_id)
        .where(ReadingTemplate.attrs["form"].astext == "power_failure",
               ReadingTemplateItem.location_id.isnot(None))
    )
    return loc or db.scalar(select(Location.id).limit(1))


def _ensure_breakdown_template(db, society_id: UUID) -> ReadingTemplate:
    t = db.scalar(select(ReadingTemplate).where(ReadingTemplate.attrs["form"].astext == FORM))
    if t is not None:
        return t
    t = ReadingTemplate(
        society_id=society_id, name="Lift Breakdown", cadence="daily", active=True,
        display_order=90, attrs={"form": FORM, "group": GROUP, "kind": "event"},
    )
    db.add(t)
    db.flush()
    db.add(ReadingTemplateItem(
        society_id=society_id, template_id=t.id, location_id=_common_location(db),
        label="Lift down", metric="duration", unit="min", required=False,
        display_order=0, attrs={"is_diff": False, "lift_role": "breakdown", "section": "Lift breakdowns"},
    ))
    db.flush()
    return t


def _lift_assets(db) -> list[Asset]:
    return list(db.execute(
        select(Asset).where(Asset.attrs["group"].astext == GROUP).order_by(Asset.name)
    ).scalars())


def _breakdown_item_id(db, tid: UUID) -> UUID | None:
    return db.scalar(select(ReadingTemplateItem.id).where(
        ReadingTemplateItem.template_id == tid,
        ReadingTemplateItem.attrs["lift_role"].astext == "breakdown"))


def _event(r: Reading) -> LiftDownEvent:
    a = r.attrs or {}
    frm = _parse_dt(a.get("off_at")) or r.taken_at
    to = _parse_dt(a.get("on_at"))
    lid = a.get("lift_id")
    return LiftDownEvent(
        id=r.id, lift_id=(UUID(lid) if lid else None), lift_name=a.get("lift_name") or "Lift",
        kind=a.get("kind") or _kind(a.get("lift_name") or ""), down_from=frm, down_to=to,
        minutes=(float(r.value) if r.value is not None else None),
        reason=(r.notes or a.get("reason")), ongoing=(to is None), reader=r.reader,
    )


def compute_status(db, now: datetime) -> LiftsStatusOut:
    tid = db.scalar(select(ReadingTemplate.id).where(ReadingTemplate.attrs["form"].astext == FORM))
    item_id = _breakdown_item_id(db, tid) if tid else None
    events: list[LiftDownEvent] = []
    if item_id is not None:
        rows = db.execute(select(Reading).where(
            Reading.template_item_id == item_id, Reading.superseded_by.is_(None),
        ).order_by(Reading.taken_at.desc()).limit(200)).scalars().all()
        events = [_event(r) for r in rows]

    def is_active(e: LiftDownEvent) -> bool:
        if e.down_from and e.down_from > now:
            return False
        return e.down_to is None or e.down_to > now

    active = [e for e in events if is_active(e)]
    down_by_lift: dict[UUID, LiftDownEvent] = {}
    for e in active:
        if e.lift_id and e.lift_id not in down_by_lift:
            down_by_lift[e.lift_id] = e

    rows_out: list[LiftStatusRow] = []
    counts = {"passenger": [0, 0], "service": [0, 0]}  # [total, down]
    for a in _lift_assets(db):
        k = _kind(a.name or "")
        counts[k][0] += 1
        d = down_by_lift.get(a.id)
        if d:
            counts[k][1] += 1
        rows_out.append(LiftStatusRow(
            asset_id=a.id, name=a.name or "Lift", position=_position(a.name or ""), kind=k,
            status="down" if d else "working",
            down_since=(d.down_from if d else None), down_until=(d.down_to if d else None),
            reason=(d.reason if d else None),
        ))
    rows_out.sort(key=lambda r: (r.kind != "passenger", r.name))

    def cc(k: str) -> LiftCounts:
        tot, dn = counts[k]
        return LiftCounts(total=tot, working=tot - dn, down=dn)

    return LiftsStatusOut(
        as_of=now, template_id=tid, passenger=cc("passenger"), service=cc("service"),
        lifts=rows_out, active=active, recent=events[:30],
    )


@router.get("/societies/{society_id}/lifts/status", response_model=LiftsStatusOut,
            dependencies=[Depends(require_electricity_view)])
def lifts_status(society_id: UUID) -> LiftsStatusOut:
    with tenant_session(society_id) as db:
        _ensure_breakdown_template(db, society_id)
        return compute_status(db, datetime.now(timezone.utc))


@router.post("/societies/{society_id}/lifts/restore/{reading_id}", response_model=LiftDownEvent,
             dependencies=[Depends(require_softservice_fill)])
def lift_restore(society_id: UUID, reading_id: UUID) -> LiftDownEvent:
    """Mark an open lift-down event as restored now (sets on_at = now, fills the downtime minutes)."""
    with tenant_session(society_id) as db:
        r = db.get(Reading, reading_id)
        if r is None or r.superseded_by is not None:
            raise HTTPException(status_code=404, detail="lift-down event not found")
        a = dict(r.attrs or {})
        now = datetime.now(timezone.utc)
        off = _parse_dt(a.get("off_at")) or r.taken_at
        a["on_at"] = now.isoformat()
        r.attrs = a
        flag_modified(r, "attrs")
        if off:
            r.value = round((now - off).total_seconds() / 60.0, 1)
        db.flush()
        return _event(r)


def working_counts(db, upto: datetime):
    """(passenger_working, passenger_total, service_working, service_total) for the glance."""
    st = compute_status(db, upto)
    return st.passenger.working, st.passenger.total, st.service.working, st.service.total
