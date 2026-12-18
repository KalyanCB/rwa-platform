"""'At a Glance' — the FM's daily report, assembled from every form we capture.

One endpoint powers the Today / Yesterday / This-week / This-month tabs under the Executive
Dashboard. It reuses the per-day Electricity / STP / Fire dashboards (summed over the period)
and the Water engine's own stock/inflow helpers (computed once over the whole range), plus
direct reads for per-DG diesel, fire-tank levels and lift status.

Aggregation: flows (EB units, water received/consumed, STP, diesel received/consumed, DG units,
outage minutes) are SUMMED over the range; stocks (diesel closing, water present, fire tanks,
lifts) are the LATEST in the range; max-demand kVA is the PEAK; fire-alarm is a per-block count
of days with an activation.
"""
from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from app.api.v1.electricity import GROUP as ELE_GROUP
from app.api.v1.electricity import _consumption, dashboard as ele_dash
from app.api.v1.fire import dashboard as fire_dash
from app.api.v1.stp import dashboard as stp_dash
from app.api.v1.water import _inflows, _levels_at, _scope_rows, _window, MAIN_SERVICES
from app.auth.deps import require_exec_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.models.locations import Location
from app.models.softservices import ChecklistEntry, ChecklistSection, ChecklistSubmission, ChecklistTask, ChecklistTemplate
from app.schemas.glance import (
    GlanceDGDiesel, GlanceDiesel, GlanceEB, GlanceFireAlarm, GlanceFireTank,
    GlanceLifts, GlanceOut, GlancePower, GlanceStp, GlanceWater,
)

router = APIRouter()
IST = ZoneInfo("Asia/Kolkata")
_MON_LABEL = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
# Fire-alarm block labels for the FM sheet (towers → block letters; clubhouse spelled out).
_BLOCK_LABEL = {
    "Areva": "A Block", "Bhaskara": "B Block", "Ciro": "C Block", "D": "D Block",
    "Eldora": "E Block", "F": "F Block", "G": "G Block", "Clubhouse": "Club House", "CH": "Club House",
}


def _sum(vals: list[float | None]) -> float | None:
    got = [v for v in vals if v is not None]
    return round(sum(got), 2) if got else None


def _dlabel(d: date_cls) -> str:
    return f"{d.day} {_MON_LABEL[d.month - 1]} {d.year}"


def _resolve(period: str, anchor: date_cls) -> tuple[date_cls, date_cls, str]:
    if period == "yesterday":
        d = anchor - timedelta(days=1)
        return d, d, _dlabel(d)
    if period == "week":
        start = anchor - timedelta(days=anchor.weekday())   # Monday of anchor's week
        return start, anchor, f"{_dlabel(start)} – {_dlabel(anchor)} · this week"
    if period == "month":
        start = anchor.replace(day=1)
        return start, anchor, f"{_MON_LABEL[anchor.month - 1]} {anchor.year} · 1–{anchor.day}"
    return anchor, anchor, _dlabel(anchor)   # today


def _diesel_availability(db, upto: datetime) -> tuple[list[GlanceDGDiesel], float | None, float | None]:
    """Latest per-DG tank + barrel litres on/before `upto` (DG Diesel Availability items)."""
    tpl_ids = db.execute(select(ReadingTemplate.id).where(
        ReadingTemplate.attrs["group"].astext == ELE_GROUP)).scalars().all()
    if not tpl_ids:
        return [], None, None
    items = db.execute(select(ReadingTemplateItem).where(
        ReadingTemplateItem.template_id.in_(tpl_ids),
        ReadingTemplateItem.attrs["ele_role"].astext.in_(("diesel_tank", "diesel_barrels")),
    ).order_by(ReadingTemplateItem.display_order)).scalars().all()
    per_dg: list[GlanceDGDiesel] = []
    tanks_total: list[float] = []
    barrels: list[float] = []
    for it in items:
        v = _consumption(db, it.id, upto, False)
        role = (it.attrs or {}).get("ele_role")
        if role == "diesel_tank":
            per_dg.append(GlanceDGDiesel(name=it.label or "DG", litres=v))
            if v is not None:
                tanks_total.append(v)
        else:
            if v is not None:
                barrels.append(v)
    return (per_dg,
            round(sum(tanks_total), 2) if tanks_total else None,
            round(sum(barrels), 2) if barrels else None)


def _lifts(db, upto: datetime) -> GlanceLifts:
    tpl = db.execute(select(ChecklistTemplate).where(
        ChecklistTemplate.name == "Lift Operational Status")).scalar_one_or_none()
    out = GlanceLifts(passenger_working=None, passenger_total=None, service_working=None, service_total=None)
    if tpl is None:
        return out
    sub = db.execute(select(ChecklistSubmission).where(
        ChecklistSubmission.template_id == tpl.id, ChecklistSubmission.created_at <= upto,
    ).order_by(ChecklistSubmission.created_at.desc())).scalars().first()
    sec_ids = db.execute(select(ChecklistSection.id).where(ChecklistSection.template_id == tpl.id)).scalars().all()
    tasks = {t.id: t for t in db.execute(select(ChecklistTask).where(ChecklistTask.section_id.in_(sec_ids))).scalars()}

    def _total(unit: str | None) -> int | None:
        if not unit:
            return None
        digits = "".join(c for c in unit if c.isdigit())
        return int(digits) if digits else None

    for t in tasks.values():
        unit = (t.attrs or {}).get("unit", "")
        tot = _total(unit)
        if "passenger" in t.text.lower():
            out.passenger_total = tot
        elif "service" in t.text.lower():
            out.service_total = tot
    if sub is not None:
        for e in db.execute(select(ChecklistEntry).where(ChecklistEntry.submission_id == sub.id)).scalars():
            t = tasks.get(e.task_id)
            if t is None:
                continue
            val = (e.attrs or {}).get("value")
            if val is None:
                continue
            if "passenger" in t.text.lower():
                out.passenger_working = int(val)
            elif "service" in t.text.lower():
                out.service_working = int(val)
    return out


@router.get("/societies/{society_id}/glance", response_model=GlanceOut,
            dependencies=[Depends(require_exec_view)])
def glance(society_id: UUID, period: str = "today", date: str | None = None) -> GlanceOut:
    anchor = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    if period not in ("today", "yesterday", "week", "month"):
        period = "today"
    frm, to, label = _resolve(period, anchor)

    # ---- per-day Electricity / STP / Fire, aggregated over the range ----
    days = [frm + timedelta(days=i) for i in range((to - frm).days + 1)]
    tot, com, fla, kva, dgu, dru = [], [], [], [], [], []
    drecv, dcons = [], []
    stp_recv, stp_used, stp_bypass = [], [], []
    alarm_days: dict[str, int] = {}
    alarm_name: dict[str, str] = {}
    first_open = last_close = None
    for i, d in enumerate(days):
        ds = d.isoformat()
        e = ele_dash(society_id, ds)
        tot.append(e.total_kwh); com.append(e.common_kwh); fla.append(e.flats_kwh)
        kva.append(e.max_demand_kva); dgu.append(e.dg_units_total)
        if e.power:
            dru.append(e.power.outage_minutes)
        if e.diesel:
            drecv.append(e.diesel.received); dcons.append(e.diesel.consumed)
            if i == 0:
                first_open = e.diesel.opening
            last_close = e.diesel.closing
        s = stp_dash(society_id, ds)
        stp_recv.append(s.received_kl); stp_used.append(s.used_kl); stp_bypass.append(s.bypass_kl)
        f = fire_dash(society_id, ds)
        for b in f.blocks:
            alarm_name[b.block] = _BLOCK_LABEL.get(b.block, b.name or b.block)
            if b.status == "activated":
                alarm_days[b.block] = alarm_days.get(b.block, 0) + 1
            else:
                alarm_days.setdefault(b.block, 0)

    outage_min = _sum(dru)
    eb = GlanceEB(
        kva_recorded=(max([v for v in kva if v is not None], default=None)),
        flats_units=_sum(fla), common_units=_sum(com), total_units=_sum(tot),
    )
    power = GlancePower(
        had_failure=bool(outage_min),
        outage_minutes=outage_min,
        dg_running_hours=(round(outage_min / 60.0, 2) if outage_min is not None else None),
        dg_units=_sum(dgu),
    )
    stp = GlanceStp(inlet_received=_sum(stp_recv), outlet_used=_sum(stp_used), bypass=_sum(stp_bypass))
    fire_alarm = [GlanceFireAlarm(block=alarm_name.get(k, k), status=("activated" if v else "normal"), count=v)
                  for k, v in alarm_days.items()]

    # ---- Water + diesel availability + lifts: computed once over the full range ----
    t0 = _window(frm)[0]
    t1 = _window(to)[1]
    with tenant_session(society_id) as db:
        scope = _scope_rows(db)
        main_ids = [r["id"] for r in scope if r["service"] in MAIN_SERVICES]
        fire_rows = [r for r in scope if r["service"] == "fire"]
        lv0 = _levels_at(db, main_ids, t0)
        lv1 = _levels_at(db, main_ids, t1)
        prev_stock = _sum([float(lv0[i]["value"]) for i in main_ids if i in lv0]) if lv0 else None
        pres_stock = _sum([float(lv1[i]["value"]) for i in main_ids if i in lv1]) if lv1 else None
        inflow = _inflows(db, t0, t1)
        man = inflow.get("manjeera"); bore = inflow.get("borewell"); tank = inflow.get("tanker")
        man = float(man) if man is not None else None
        bore = float(bore) if bore is not None else None
        tank = float(tank) if tank is not None else None
        total_in = _sum([man, bore, tank])
        consumption = (round((prev_stock or 0) + (total_in or 0) - (pres_stock or 0), 2)
                       if (prev_stock is not None and pres_stock is not None) else None)
        fire_ids = [r["id"] for r in fire_rows]
        flv = _levels_at(db, fire_ids, t1)
        fire_tanks = [GlanceFireTank(
            block=(r["name"] or "").replace(" Fire Tank", "").strip() or r["name"],
            kl=(float(flv[r["id"]]["value"]) if r["id"] in flv else None),
        ) for r in fire_rows]
        water = GlanceWater(
            previous_stock=prev_stock, manjeera_received=man, borewell_received=bore,
            tanker_received=tank, present_stock=pres_stock, total_consumption=consumption,
            fire_tanks=fire_tanks,
        )
        per_dg, in_sets, in_barrels = _diesel_availability(db, t1)
        lifts = _lifts(db, t1)

    diesel = GlanceDiesel(
        opening=first_open, received=_sum(drecv), consumed=_sum(dcons), closing=last_close,
        per_dg=per_dg, in_dg_sets=in_sets, in_barrels=in_barrels,
    )

    return GlanceOut(
        period=period, from_date=frm.isoformat(), to_date=to.isoformat(), label=label,
        eb=eb, power=power, diesel=diesel, water=water, fire_alarm=fire_alarm, lifts=lifts, stp=stp,
    )
