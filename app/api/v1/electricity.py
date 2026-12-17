"""Electricity dashboard — reads every Electricity form for the day and rolls them up.

Rides the generic Readings engine: templates with attrs.group=='Electricity Readings' whose
items are tagged in attrs.ele_role:
  ht_kwh | ht_kvah | ht_md | common | tower_csp     (Daily Electricity Reading)
  dg_kwh                                             (DG Unit Generation)
  diesel_tank | diesel_barrels                       (DG Diesel Availability)
Capture happens on the Readings forms; this endpoint computes consumption = closing(date) −
previous closing (diff meters) or the direct value (is_diff:false), keyed by template_item_id.

Diesel stock is DERIVED, not entered: closing = Σ availability today, opening = Σ availability
yesterday, received = Diesel Receipts (pending form), consumed = opening + received − closing."""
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
from app.schemas.electricity import EleDashboardOut, EleDieselOut, EleMeterOut

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
GROUP = "Electricity Readings"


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
    prev_upto = datetime.combine(d - timedelta(days=1), time.max, tzinfo=IST).astimezone(timezone.utc)

    with tenant_session(society_id) as db:
        tpl_ids = db.execute(select(ReadingTemplate.id).where(
            ReadingTemplate.society_id == society_id,
            ReadingTemplate.attrs["group"].astext == GROUP)).scalars().all()
        if not tpl_ids:
            return EleDashboardOut(
                date=d.isoformat(), configured=False, total_kwh=None, common_kwh=0.0, flats_kwh=None,
                pct_common=None, ht_kvah=None, power_factor=None, max_demand_kva=None,
                common_meters=[], towers=[], dg_units_total=None, dg_meters=[], diesel=None, missing=[])
        items = db.execute(select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id.in_(tpl_ids)).order_by(ReadingTemplateItem.display_order)).scalars().all()

        total = ht_kvah = md = None
        common_total = 0.0
        common_meters: list[EleMeterOut] = []
        towers: list[EleMeterOut] = []
        dg_meters: list[EleMeterOut] = []
        dg_total: float | None = None
        avail_ids: list[UUID] = []   # DG-wise diesel availability items (tanks + barrels)
        missing: list[str] = []

        for it in items:
            a = it.attrs or {}
            role = a.get("ele_role")
            is_diff = bool(a.get("is_diff", True))
            val = _consumption(db, it.id, upto, is_diff)
            label = it.label or "meter"
            if role == "ht_kwh":
                total = val
            elif role == "ht_kvah":
                ht_kvah = val
            elif role == "ht_md":
                md = val
            elif role in ("common", "tower_csp"):
                if val is None:
                    missing.append(label)
                else:
                    common_total += val
                m = EleMeterOut(label=label, role=role, key=a.get("sub") or a.get("tower"),
                                name=a.get("tower_name"), consumption=val)
                (towers if role == "tower_csp" else common_meters).append(m)
            elif role == "dg_kwh":
                if val is None:
                    missing.append(label)
                else:
                    dg_total = (dg_total or 0.0) + val
                dg_meters.append(EleMeterOut(label=label, role=role, key=str(a.get("dg") or ""),
                                             name=a.get("dg_name"), consumption=val))
            elif role in ("diesel_tank", "diesel_barrels"):
                avail_ids.append(it.id)

        flats = (total - common_total) if total is not None else None
        pct = (common_total / total * 100.0) if total else None
        pf = (total / ht_kvah) if (total is not None and ht_kvah) else None

        # Diesel is DERIVED from DG-wise availability: closing = Σ today, opening = Σ yesterday,
        # received = Diesel Receipts (pending), consumed = opening + received − closing.
        diesel_out = None
        if avail_ids:
            today_vals = [v for i in avail_ids if (v := _consumption(db, i, upto, False)) is not None]
            prev_vals = [v for i in avail_ids if (v := _consumption(db, i, prev_upto, False)) is not None]
            closing = round(sum(today_vals), 2) if today_vals else None
            opening = round(sum(prev_vals), 2) if prev_vals else None
            received = None   # from the Diesel Receipts form (not built yet)
            consumed = (round((opening or 0) + (received or 0) - (closing or 0), 2)
                        if (opening is not None and closing is not None) else None)
            if opening is not None or closing is not None:
                diesel_out = EleDieselOut(opening=opening, received=received, consumed=consumed, closing=closing)

        return EleDashboardOut(
            date=d.isoformat(), configured=True, total_kwh=total, common_kwh=round(common_total, 2),
            flats_kwh=(round(flats, 2) if flats is not None else None),
            pct_common=(round(pct, 1) if pct is not None else None),
            ht_kvah=ht_kvah, power_factor=(round(pf, 3) if pf is not None else None),
            max_demand_kva=md, common_meters=common_meters, towers=towers,
            dg_units_total=(round(dg_total, 2) if dg_total is not None else None), dg_meters=dg_meters,
            diesel=diesel_out, missing=missing,
        )
