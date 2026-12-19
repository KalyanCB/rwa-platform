"""Gas Bank dashboard — daily cylinder counts per bank + latest pressure round.

Rides the Readings engine: templates with attrs.group=='Gas Readings'. Items are tagged
attrs.gas_role:
  bank_count   (+ attrs.bank = "A,B&C"|"D&E"|"F&G", attrs.count = active|standby|full|empty)
  purchased    cylinders purchased that day
  pressure     (+ attrs.point) pressure at a manifold point (kg/cm²)
  basement     basement supply-pipes check (OK|Issue)
All entered as direct same-day values (is_diff:false); bank total = active+standby+full+empty."""
from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime, time, timezone

from app.services.consumption_day import consumption_date, day_bounds, day_upto
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.auth.deps import require_electricity_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.schemas.gas import GasBankOut, GasDashboardOut, GasPressureOut

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
GROUP = "Gas Readings"
BANK_ORDER = ["A,B&C", "D&E", "F&G"]


def _latest(db, item_id: UUID, frm: datetime, upto: datetime):
    """(value, taken_at) of the latest non-superseded reading within [frm, upto], else (None, None).
    Gas readings are same-day values — no carry-forward."""
    row = db.execute(
        select(Reading.value, Reading.taken_at).where(
            Reading.template_item_id == item_id, Reading.superseded_by.is_(None),
            Reading.taken_at >= frm, Reading.taken_at <= upto, Reading.value.isnot(None),
        ).order_by(Reading.taken_at.desc()).limit(1)
    ).first()
    return (float(row[0]), row[1]) if row else (None, None)


def _latest_note(db, item_id: UUID, frm: datetime, upto: datetime):
    """(notes, taken_at) of the latest non-superseded reading within [frm, upto] (for check items)."""
    row = db.execute(
        select(Reading.notes, Reading.taken_at).where(
            Reading.template_item_id == item_id, Reading.superseded_by.is_(None),
            Reading.taken_at >= frm, Reading.taken_at <= upto,
        ).order_by(Reading.taken_at.desc()).limit(1)
    ).first()
    return (row[0], row[1]) if row else (None, None)


@router.get("/societies/{society_id}/gas/dashboard", response_model=GasDashboardOut,
            dependencies=[Depends(require_electricity_view)])
def dashboard(society_id: UUID, date: str | None = None) -> GasDashboardOut:
    d = date_cls.fromisoformat(date) if date else consumption_date(datetime.now(timezone.utc))
    frm, _ = day_bounds(d)        # consumption day: 03:00 IST → 03:00 IST (post-midnight close → prev day)
    upto = day_upto(d)
    empty = GasDashboardOut(
        date=d.isoformat(), configured=False, banks=[], grand_active=None, grand_standby=None,
        grand_full=None, grand_empty=None, grand_total=None, purchased_today=None, bank_taken_at=None,
        pressures=[], basement_status=None, pressure_taken_at=None)

    with tenant_session(society_id) as db:
        tpl_ids = db.execute(select(ReadingTemplate.id).where(
            ReadingTemplate.society_id == society_id,
            ReadingTemplate.attrs["group"].astext == GROUP)).scalars().all()
        if not tpl_ids:
            return empty
        items = db.execute(select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id.in_(tpl_ids)).order_by(ReadingTemplateItem.display_order)).scalars().all()

        # bank counts  → {bank: {count: value}}
        bank_vals: dict[str, dict[str, int | None]] = {b: {"active": None, "standby": None, "full": None, "empty": None} for b in BANK_ORDER}
        purchased = None
        bank_ts: datetime | None = None
        pressures: list[GasPressureOut] = []
        basement_status = None
        pressure_ts: datetime | None = None

        for it in items:
            a = it.attrs or {}
            role = a.get("gas_role")
            if role == "bank_count":
                bank = a.get("bank"); count = a.get("count")
                if bank in bank_vals and count in bank_vals[bank]:
                    v, ts = _latest(db, it.id, frm, upto)
                    bank_vals[bank][count] = int(v) if v is not None else None
                    if ts and (bank_ts is None or ts > bank_ts):
                        bank_ts = ts
            elif role == "purchased":
                v, ts = _latest(db, it.id, frm, upto)
                if v is not None:
                    purchased = v
                    if ts and (bank_ts is None or ts > bank_ts):
                        bank_ts = ts
            elif role == "pressure":
                v, ts = _latest(db, it.id, frm, upto)
                pressures.append(GasPressureOut(point=a.get("point") or (it.label or "point"), value=v, unit=it.unit or "kg/cm²"))
                if ts and (pressure_ts is None or ts > pressure_ts):
                    pressure_ts = ts
            elif role == "basement":
                note, ts = _latest_note(db, it.id, frm, upto)
                if note is not None:
                    basement_status = note
                    if ts and (pressure_ts is None or ts > pressure_ts):
                        pressure_ts = ts

        banks: list[GasBankOut] = []
        g_a = g_s = g_f = g_e = g_t = None
        for b in BANK_ORDER:
            cv = bank_vals[b]
            parts = [cv["active"], cv["standby"], cv["full"], cv["empty"]]
            total = sum(p for p in parts if p is not None) if any(p is not None for p in parts) else None
            banks.append(GasBankOut(bank=b, active=cv["active"], standby=cv["standby"],
                                    full=cv["full"], empty=cv["empty"], total=total))
            if any(p is not None for p in parts):
                g_a = (g_a or 0) + (cv["active"] or 0)
                g_s = (g_s or 0) + (cv["standby"] or 0)
                g_f = (g_f or 0) + (cv["full"] or 0)
                g_e = (g_e or 0) + (cv["empty"] or 0)
                g_t = (g_t or 0) + (total or 0)

        return GasDashboardOut(
            date=d.isoformat(), configured=True, banks=banks,
            grand_active=g_a, grand_standby=g_s, grand_full=g_f, grand_empty=g_e, grand_total=g_t,
            purchased_today=purchased, bank_taken_at=bank_ts.isoformat() if bank_ts else None,
            pressures=pressures, basement_status=basement_status,
            pressure_taken_at=pressure_ts.isoformat() if pressure_ts else None,
        )
