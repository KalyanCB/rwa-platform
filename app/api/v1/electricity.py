"""Electricity dashboard — daily HT + sub-meter closing readings → total vs common split.

Rides the generic Readings engine: a template named 'Daily Electricity Reading' (group
'Electricity Readings') whose items are the meters, each item tagged in attrs.ele_role
(ht_kwh | ht_kvah | ht_md | common | tower_csp). Capture happens on the Readings screen;
this endpoint computes consumption = closing(date) − previous closing, per meter."""
from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.auth.deps import require_electricity_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.schemas.electricity import EleDashboardOut, EleMeterOut

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
TPL_NAME = "Daily Electricity Reading"


def _consumption(db, item_id: UUID, upto: datetime, is_diff: bool) -> float | None:
    """Latest reading on/before `upto`; for diff meters, minus the one before it."""
    rows = db.execute(
        select(Reading.value, Reading.taken_at).where(
            Reading.template_item_id == item_id, Reading.superseded_by.is_(None),
            Reading.taken_at <= upto, Reading.value.isnot(None),
        ).order_by(Reading.taken_at.desc()).limit(2)
    ).all()
    if not rows:
        return None
    latest = float(rows[0][0])
    if not is_diff:
        return latest
    if len(rows) < 2:
        return None
    delta = latest - float(rows[1][0])
    return delta if delta >= 0 else None     # meter rollover/reset → treat as unknown


@router.get("/societies/{society_id}/electricity/dashboard", response_model=EleDashboardOut,
            dependencies=[Depends(require_electricity_view)])
def dashboard(society_id: UUID, date: str | None = None) -> EleDashboardOut:
    d = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    upto = datetime.combine(d, time.max, tzinfo=IST).astimezone(timezone.utc)

    with tenant_session(society_id) as db:
        tpl = db.execute(select(ReadingTemplate).where(
            ReadingTemplate.society_id == society_id, ReadingTemplate.name == TPL_NAME)).scalar_one_or_none()
        if tpl is None:
            return EleDashboardOut(date=d.isoformat(), total_kwh=None, common_kwh=0.0, flats_kwh=None,
                                   pct_common=None, ht_kvah=None, power_factor=None, max_demand_kva=None,
                                   common_meters=[], towers=[], missing=[], configured=False)
        items = db.execute(select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id == tpl.id).order_by(ReadingTemplateItem.display_order)).scalars().all()

        total = ht_kvah = md = None
        common_total = 0.0
        common_meters: list[EleMeterOut] = []
        towers: list[EleMeterOut] = []
        missing: list[str] = []

        for it in items:
            a = it.attrs or {}
            role = a.get("ele_role")
            is_diff = bool(a.get("is_diff", True))
            val = _consumption(db, it.id, upto, is_diff)
            if role == "ht_kwh":
                total = val
            elif role == "ht_kvah":
                ht_kvah = val
            elif role == "ht_md":
                md = val
            elif role in ("common", "tower_csp"):
                if val is None:
                    missing.append(it.label or "meter")
                else:
                    common_total += val
                m = EleMeterOut(label=it.label or "meter", role=role,
                                key=a.get("sub") or a.get("tower"), name=a.get("tower_name"), consumption=val)
                (towers if role == "tower_csp" else common_meters).append(m)

        flats = (total - common_total) if total is not None else None
        pct = (common_total / total * 100.0) if total else None
        pf = (total / ht_kvah) if (total is not None and ht_kvah) else None

        return EleDashboardOut(
            date=d.isoformat(), total_kwh=total, common_kwh=round(common_total, 2),
            flats_kwh=(round(flats, 2) if flats is not None else None),
            pct_common=(round(pct, 1) if pct is not None else None),
            ht_kvah=ht_kvah, power_factor=(round(pf, 3) if pf is not None else None),
            max_demand_kva=md, common_meters=common_meters, towers=towers,
            missing=missing, configured=True,
        )
