"""STP dashboard — daily inlet/outlet RL readings → water received & used.

Rides the Readings engine: templates with attrs.group=='STP Readings' whose items are tagged
attrs.stp_role (inlet_open | inlet_close | outlet_open | outlet_close), entered as direct
values (is_diff:false) in one daily round. Received = inlet_close − inlet_open; Used =
outlet_close − outlet_open (digits in → KL)."""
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
from app.schemas.stp import StpDashboardOut

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
GROUP = "STP Readings"


def _latest(db, item_id: UUID, frm: datetime, upto: datetime):
    """(value, taken_at) of the latest non-superseded reading within [frm, upto] (the selected
    day), else (None, None). STP readings are same-day values, so there is no carry-forward."""
    row = db.execute(
        select(Reading.value, Reading.taken_at).where(
            Reading.template_item_id == item_id, Reading.superseded_by.is_(None),
            Reading.taken_at >= frm, Reading.taken_at <= upto, Reading.value.isnot(None),
        ).order_by(Reading.taken_at.desc()).limit(1)
    ).first()
    return (float(row[0]), row[1]) if row else (None, None)


@router.get("/societies/{society_id}/stp/dashboard", response_model=StpDashboardOut,
            dependencies=[Depends(require_electricity_view)])
def dashboard(society_id: UUID, date: str | None = None) -> StpDashboardOut:
    d = date_cls.fromisoformat(date) if date else consumption_date(datetime.now(timezone.utc))
    frm, _ = day_bounds(d)        # consumption day: 03:00 IST → 03:00 IST (post-midnight close → prev day)
    upto = day_upto(d)

    with tenant_session(society_id) as db:
        tpl_ids = db.execute(select(ReadingTemplate.id).where(
            ReadingTemplate.society_id == society_id,
            ReadingTemplate.attrs["group"].astext == GROUP)).scalars().all()
        if not tpl_ids:
            return StpDashboardOut(date=d.isoformat(), configured=False, inlet_open=None, inlet_close=None,
                                   outlet_open=None, outlet_close=None, received_kl=None, used_kl=None,
                                   bypass_kl=None, taken_at=None)
        items = db.execute(select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id.in_(tpl_ids))).scalars().all()

        vals: dict[str, float | None] = {"inlet_open": None, "inlet_close": None, "outlet_open": None,
                                         "outlet_close": None, "bypass": None}
        latest_ts: datetime | None = None
        for it in items:
            role = (it.attrs or {}).get("stp_role")
            if role in vals:
                v, ts = _latest(db, it.id, frm, upto)
                vals[role] = v
                if ts and (latest_ts is None or ts > latest_ts):
                    latest_ts = ts

        def diff(a: str, b: str) -> float | None:
            x, y = vals[a], vals[b]
            if x is None or y is None:
                return None
            r = x - y
            return round(r, 2) if r >= 0 else None

        return StpDashboardOut(
            date=d.isoformat(), configured=True,
            inlet_open=vals["inlet_open"], inlet_close=vals["inlet_close"],
            outlet_open=vals["outlet_open"], outlet_close=vals["outlet_close"],
            received_kl=diff("inlet_close", "inlet_open"),
            used_kl=diff("outlet_close", "outlet_open"),
            bypass_kl=vals["bypass"],
            taken_at=latest_ts.isoformat() if latest_ts else None,
        )
