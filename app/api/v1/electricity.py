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
from sqlalchemy import func, select

from app.auth.deps import require_electricity_view
from app.services.consumption_day import consumption_date, day_bounds, day_upto
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.schemas.electricity import (
    EleDashboardOut, EleDieselOut, EleMeterOut, EleOutageOut, ElePowerOut,
)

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


def _peak(db, item_id: UUID, frm: datetime, upto: datetime) -> float | None:
    """Highest reading recorded in [frm, upto] — for max-demand (kVA), which is a peak, not a
    running total, so the day shows the peak recorded that day rather than the latest reading."""
    v = db.scalar(
        select(func.max(Reading.value)).where(
            Reading.template_item_id == item_id, Reading.superseded_by.is_(None),
            Reading.value.isnot(None), Reading.taken_at >= frm, Reading.taken_at <= upto,
        )
    )
    return float(v) if v is not None else None


def _sum_day(db, item_ids: list[UUID], frm: datetime, upto: datetime) -> float | None:
    """Sum of every (non-superseded) reading for these items within [frm, upto] — used for
    append-a-row items like diesel receipts, where the day holds many rows, not a running meter."""
    if not item_ids:
        return None
    rows = db.execute(
        select(Reading.value).where(
            Reading.template_item_id.in_(item_ids), Reading.superseded_by.is_(None),
            Reading.taken_at >= frm, Reading.taken_at <= upto, Reading.value.isnot(None),
        )
    ).all()
    return round(sum(float(v[0]) for v in rows), 2) if rows else None


def _day_outages(db, item_ids: list[UUID], frm: datetime, upto: datetime) -> list[EleOutageOut]:
    """Each power-failure row for the day as an outage window (off→on, minutes, note)."""
    if not item_ids:
        return []
    rows = db.execute(
        select(Reading.value, Reading.attrs, Reading.notes).where(
            Reading.template_item_id.in_(item_ids), Reading.superseded_by.is_(None),
            Reading.taken_at >= frm, Reading.taken_at <= upto,
        ).order_by(Reading.taken_at)
    ).all()
    out: list[EleOutageOut] = []
    for v, a, n in rows:
        a = a or {}
        out.append(EleOutageOut(
            off_at=a.get("off_at"), on_at=a.get("on_at"),
            minutes=(float(v) if v is not None else None), note=(n or a.get("note")),
        ))
    return out


@router.get("/societies/{society_id}/electricity/dashboard", response_model=EleDashboardOut,
            dependencies=[Depends(require_electricity_view)])
def dashboard(society_id: UUID, date: str | None = None) -> EleDashboardOut:
    # Consumption day runs 03:00 IST → 03:00 IST, so a closing reading logged just after
    # midnight counts toward the day that just ended (see app/services/consumption_day.py).
    d = date_cls.fromisoformat(date) if date else consumption_date(datetime.now(timezone.utc))
    frm, _ = day_bounds(d)
    upto = day_upto(d)
    prev_upto = day_upto(d - timedelta(days=1))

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

        total = ht_kvah = md = real_kwh = None
        common_total = 0.0
        common_n = 0        # common/tower meters that actually had a computable value
        common_missing = 0  # common/tower meters configured but not yet computable today
        common_meters: list[EleMeterOut] = []
        towers: list[EleMeterOut] = []
        dg_meters: list[EleMeterOut] = []
        dg_total: float | None = None
        avail_ids: list[UUID] = []   # DG-wise diesel availability items (tanks + barrels)
        received_ids: list[UUID] = []  # Diesel Receipts items (append-a-row, summed over the day)
        outage_ids: list[UUID] = []    # Power Failure items (one row per outage window)
        missing: list[str] = []

        for it in items:
            a = it.attrs or {}
            role = a.get("ele_role")
            is_diff = bool(a.get("is_diff", True))
            # Multiplying factor (attrs.mf, default 1): HT CT/PT ratio for the HT meters, and the
            # unit scale for sub-meters whose register reads in thousand-units (×1000 → kWh).
            mf = float(a.get("mf") or 1)
            val = _consumption(db, it.id, upto, is_diff)
            if val is not None:
                val = val * mf
            label = it.label or "meter"
            if role == "ht_kwh":
                real_kwh = val          # HT real energy (kWh) — kept only for power factor
            elif role == "ht_kvah":
                # HT is billed on apparent energy: Total EB consumption = kVAh differential × mf.
                ht_kvah = val
                total = val
            elif role == "ht_md":
                # Max demand is a PEAK, not a running total — take the highest reading recorded
                # in the day, then apply the metering multiplying factor (actual kVA = peak × mf).
                pk = _peak(db, it.id, frm, upto)
                md = (pk * mf) if pk is not None else None
            elif role in ("common", "tower_csp"):
                if val is None:
                    missing.append(label)
                    common_missing += 1
                else:
                    common_total += val
                    common_n += 1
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
            elif role == "diesel_received":
                received_ids.append(it.id)
            elif role == "power_outage":
                outage_ids.append(it.id)

        # The flats-vs-common split is only meaningful when EVERY common/tower meter is known;
        # a missing sub-meter would understate common and overstate flats, so show "—" instead.
        common_known = common_missing == 0
        flats = (total - common_total) if (total is not None and common_known) else None
        pct = (common_total / total * 100.0) if (total and common_known) else None
        pf = (real_kwh / ht_kvah) if (real_kwh is not None and ht_kvah) else None

        # Diesel is DERIVED from DG-wise availability: closing = Σ today, opening = Σ yesterday,
        # received = Σ Diesel Receipts for the day, consumed = opening + received − closing.
        received = _sum_day(db, received_ids, frm, upto)
        diesel_out = None
        if avail_ids or received is not None:
            today_vals = [v for i in avail_ids if (v := _consumption(db, i, upto, False)) is not None]
            prev_vals = [v for i in avail_ids if (v := _consumption(db, i, prev_upto, False)) is not None]
            closing = round(sum(today_vals), 2) if today_vals else None
            opening = round(sum(prev_vals), 2) if prev_vals else None
            consumed = (round((opening or 0) + (received or 0) - (closing or 0), 2)
                        if (opening is not None and closing is not None) else None)
            if opening is not None or closing is not None or received is not None:
                diesel_out = EleDieselOut(opening=opening, received=received, consumed=consumed, closing=closing)

        # Power failures (outage windows) — each row is one cut; the DG ran that whole window.
        outages = _day_outages(db, outage_ids, frm, upto)
        power_out = None
        if outages:
            mins = [o.minutes for o in outages if o.minutes is not None]
            power_out = ElePowerOut(
                outage_count=len(outages),
                outage_minutes=(round(sum(mins), 1) if mins else None),
                outages=outages,
            )

        return EleDashboardOut(
            date=d.isoformat(), configured=True, total_kwh=total,
            common_kwh=(round(common_total, 2) if (common_n and common_known) else None),
            flats_kwh=(round(flats, 2) if flats is not None else None),
            pct_common=(round(pct, 1) if pct is not None else None),
            ht_kvah=ht_kvah, power_factor=(round(pf, 3) if pf is not None else None),
            max_demand_kva=md, common_meters=common_meters, towers=towers,
            dg_units_total=(round(dg_total, 2) if dg_total is not None else None), dg_meters=dg_meters,
            diesel=diesel_out, power=power_out, missing=missing,
        )
