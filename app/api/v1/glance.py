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
from datetime import datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from app.api.v1.electricity import GROUP as ELE_GROUP
from app.api.v1.electricity import _consumption, dashboard as ele_dash
from app.api.v1.fire import dashboard as fire_dash
from app.api.v1.gas import dashboard as gas_dash
from app.api.v1.stp import dashboard as stp_dash
from app.api.v1.softservices import get_consolidated, _build_day_plan
from app.api.v1.lifts import working_counts as lifts_working_counts
from app.services.consumption_day import day_bounds
from app.api.v1.water import _inflows, _levels_at, _scope_rows, _window, MAIN_SERVICES
from app.auth.deps import require_exec_view
from app.db.session import tenant_session
from app.models import Reading, ReadingTemplate, ReadingTemplateItem
from app.models.locations import Location
from app.models.softservices import ChecklistEntry, ChecklistObservation, ChecklistSection, ChecklistSubmission, ChecklistTask, ChecklistTemplate
from app.models.spatial import Cluster
from app.schemas.glance import (
    ElectricityCardOut, ElectricityOutage, FireCardOut, FireTankLevel, GasCardOut, GasPressurePoint, GlanceGas,
    GlanceDGDiesel, GlanceDeployLine, GlanceDeployment, GlanceDiesel, GlanceEB, GlanceFireAlarm,
    GlanceFireTank, GlanceHkTower, GlanceHousekeeping, GlanceLifts, GlanceOut, GlancePower, GlanceStp,
    GlanceWater, StpCardOut,
)

# Tunable executive-dashboard thresholds (start sensible; adjust per site).
STP_PH_MIN, STP_PH_MAX = 6.5, 8.5
STP_TDS_MAX = 2100.0           # ppm — treated water for reuse
GAS_PRESSURE_MIN = 0.5         # kg/cm² — manifold low-pressure flag


def _ist_day_bounds(d: date_cls) -> tuple[datetime, datetime]:
    """UTC [start, end) for consumption day `d` (03:00 IST → 03:00 IST): a closing reading
    logged just after midnight counts toward the day that just ended."""
    return day_bounds(d)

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
    """Working/total per lift kind, derived from the 28 lift assets minus any lift that has an
    open breakdown event at `upto` (see app/api/v1/lifts.py). Totals are None when no lifts are
    tagged group='lift' yet."""
    pw, pt, sw, st = lifts_working_counts(db, upto)
    if (pt or 0) == 0 and (st or 0) == 0:
        return GlanceLifts(passenger_working=None, passenger_total=None, service_working=None, service_total=None)
    return GlanceLifts(passenger_working=pw, passenger_total=pt, service_working=sw, service_total=st)


def _deployment(db, days: list[date_cls]) -> GlanceDeployment:
    """Per-department staff deployment over the range, from the daily deployment sheets. For a
    single day, `present`/`short` are that day's; for a week/month, `present` is the average over
    the days a sheet was filled. Agreed headcount comes from the service contracts (constant)."""
    from app.api.v1.softservices import agreed_staffing_summary
    # department -> {label, agreed, tracked, present_days:[int], days_total}
    acc: dict[str, dict] = {}
    for d in days:
        for r in agreed_staffing_summary(db, d):
            dep = r["department"]
            a = acc.setdefault(dep, {"label": r["label"], "agreed": r["agreed_total"],
                                     "tracked": r["tracked"], "present_days": []})
            a["agreed"] = r["agreed_total"]
            a["label"] = r["label"]
            a["tracked"] = r["tracked"]
            if r["has_data"] and r["present"] is not None:
                a["present_days"].append(int(r["present"]))
    lines: list[GlanceDeployLine] = []
    tot_agreed = 0
    tot_present: int | None = None
    for dep, a in acc.items():
        agreed = int(a["agreed"])
        pdays = a["present_days"]
        present = round(sum(pdays) / len(pdays)) if pdays else None
        short = max(0, agreed - present) if present is not None else None
        tot_agreed += agreed
        if present is not None:
            tot_present = (tot_present or 0) + present
        lines.append(GlanceDeployLine(
            department=dep, label=a["label"], agreed=agreed, present=present, short=short,
            days_filled=len(pdays), days_total=len(days), tracked=bool(a["tracked"]),
        ))
    return GlanceDeployment(lines=lines, total_agreed=tot_agreed, total_present=tot_present)


@router.get("/societies/{society_id}/exec/electricity", response_model=ElectricityCardOut,
            dependencies=[Depends(require_exec_view)])
def exec_electricity(society_id: UUID, date: str | None = None) -> ElectricityCardOut:
    """ELECTRICITY status card for the executive dashboard — grid-vs-DG now, today's peak
    demand, yesterday's closed units, today's power cuts, and diesel days-of-cover."""
    anchor = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    e_today = ele_dash(society_id, anchor.isoformat())
    # last 7 days (yesterday back) for yesterday's units + diesel daily-consumption average
    hist = {i: ele_dash(society_id, (anchor - timedelta(days=i)).isoformat()) for i in range(1, 8)}
    e_yest = hist[1]

    # grid vs DG now — an outage row today with off_at but no on_at is in progress
    on_dg, dg_since = False, None
    if e_today.power and e_today.power.outages:
        for o in e_today.power.outages:
            if getattr(o, "off_at", None) and not getattr(o, "on_at", None):
                on_dg, dg_since = True, o.off_at

    closing = e_today.diesel.closing if e_today.diesel else None
    cons = [h.diesel.consumed for h in hist.values()
            if h.diesel and h.diesel.consumed is not None and h.diesel.consumed > 0]
    avg_daily = (sum(cons) / len(cons)) if cons else None
    days_cover = round(closing / avg_daily, 1) if (closing is not None and avg_daily) else None
    diesel_low = days_cover is not None and days_cover < 2.0

    oc = e_today.power.outage_count if e_today.power else 0
    om = e_today.power.outage_minutes if e_today.power else None
    outages = [ElectricityOutage(off_at=getattr(o, "off_at", None), on_at=getattr(o, "on_at", None),
                                 minutes=getattr(o, "minutes", None))
               for o in (e_today.power.outages if e_today.power else [])]

    exceptions: list[str] = []
    if on_dg:
        exceptions.append("DG running now")
    if diesel_low:
        exceptions.append(f"Diesel low · ~{days_cover}d cover")
    if oc:
        exceptions.append(f"{oc} power cut{'s' if oc != 1 else ''} today"
                          + (f" · {int(om)} min" if om else ""))
    status = ("alert" if on_dg or (days_cover is not None and days_cover < 1.0)
              else "warn" if (diesel_low or oc) else "ok")

    return ElectricityCardOut(
        status=status, on_dg_now=on_dg, dg_since=dg_since,
        max_demand_kva=e_today.max_demand_kva,
        units_label=_dlabel(anchor - timedelta(days=1)),
        total_units=e_yest.total_kwh, common_units=e_yest.common_kwh,
        outage_count_today=oc, outage_minutes_today=om, outages_today=outages,
        diesel_closing_l=closing, diesel_days_cover=days_cover, diesel_low=diesel_low,
        exceptions=exceptions,
    )


@router.get("/societies/{society_id}/exec/fire", response_model=FireCardOut,
            dependencies=[Depends(require_exec_view)])
def exec_fire(society_id: UUID, date: str | None = None) -> FireCardOut:
    """FIRE status card — pump-room readiness today, fire-tank levels vs reserve, alarm
    activations today, and whether this month's extinguisher check is done."""
    from app.models.water import TankDetail
    anchor = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    f = fire_dash(society_id, anchor.isoformat())
    alarms = f.activated_count or 0
    alarm_blocks = [(b.name or b.block) for b in f.blocks if b.status == "activated"]

    with tenant_session(society_id) as db:
        fp = db.execute(select(ChecklistTemplate).where(
            ChecklistTemplate.society_id == society_id, ChecklistTemplate.kind == "checklist",
            ChecklistTemplate.attrs["group"].astext == "fire_pump")).scalars().first()
        rooms = list(db.execute(select(Cluster).where(
            Cluster.society_id == society_id, Cluster.kind == "high_rise")).scalars().all())
        if fp and (fp.attrs or {}).get("include_clubhouse"):
            rooms += list(db.execute(select(Cluster).where(
                Cluster.society_id == society_id, Cluster.kind == "clubhouse")).scalars().all())
        checked_ids: set = set()
        if fp:
            checked_ids = set(db.execute(select(ChecklistSubmission.cluster_id).where(
                ChecklistSubmission.template_id == fp.id, ChecklistSubmission.round_day == anchor,
                ChecklistSubmission.status.in_(["live", "verified"]))).scalars().all())
        checked = sum(1 for r in rooms if r.id in checked_ids)
        missing = [r.name for r in rooms if r.id not in checked_ids]

        scope = _scope_rows(db)
        fire_rows = [r for r in scope if r["service"] == "fire"]
        fire_ids = [r["id"] for r in fire_rows]
        flv = _levels_at(db, fire_ids, None)
        reserves = dict(db.execute(select(TankDetail.location_id, TankDetail.min_reserve_kl)
                                   .where(TankDetail.service == "fire")).all())
        tanks: list[FireTankLevel] = []
        mins: list[float] = []
        for r in fire_rows:
            kl = float(flv[r["id"]]["value"]) if r["id"] in flv else None
            res = reserves.get(r["id"])
            res = float(res) if res is not None else None
            low = kl is not None and res is not None and kl < res
            block = (r["name"] or "").replace(" Fire Tank", "").strip() or (r["name"] or "Tank")
            tanks.append(FireTankLevel(block=block, kl=kl, reserve_kl=res, low=low))
            if kl is not None:
                mins.append(kl)
        min_tank = min(mins) if mins else None
        tank_low = any(t.low for t in tanks)

        ext = db.execute(select(ChecklistTemplate).where(
            ChecklistTemplate.society_id == society_id, ChecklistTemplate.kind == "checklist",
            ChecklistTemplate.attrs["group"].astext == "fire_extinguisher")).scalars().first()
        ext_done = None
        if ext:
            cnt = db.scalar(select(func.count()).select_from(ChecklistSubmission).where(
                ChecklistSubmission.template_id == ext.id,
                ChecklistSubmission.round_day >= anchor.replace(day=1),
                ChecklistSubmission.status.in_(["live", "verified"]))) or 0
            ext_done = bool(cnt)

    exceptions: list[str] = []
    if alarms:
        exceptions.append(f"Alarm activated: {', '.join(alarm_blocks) or f'{alarms} block(s)'}")
    if tank_low:
        exceptions.append("Fire tank below reserve: " + ", ".join(t.block for t in tanks if t.low))
    if rooms and missing:
        head = ", ".join(missing[:2]) + (f" +{len(missing) - 2}" if len(missing) > 2 else "")
        exceptions.append(f"{len(missing)} pump room(s) not checked: {head}")
    if ext_done is False:
        exceptions.append("Extinguisher check pending this month")
    status = ("alert" if alarms or tank_low
              else "warn" if ((rooms and missing) or ext_done is False) else "ok")

    return FireCardOut(
        status=status, pump_rooms_checked=checked, pump_rooms_total=len(rooms),
        pump_rooms_missing=missing, tanks=tanks, min_tank_kl=min_tank, tank_low=tank_low,
        alarms_active_today=alarms, alarm_blocks=alarm_blocks, extinguisher_check_done=ext_done,
        exceptions=exceptions,
    )


@router.get("/societies/{society_id}/exec/stp", response_model=StpCardOut,
            dependencies=[Depends(require_exec_view)])
def exec_stp(society_id: UUID, date: str | None = None) -> StpCardOut:
    """STP status card — today's inlet/outlet/bypass, final-tank pH & TDS, colour logged,
    and how many shift logs are in today."""
    anchor = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    s = stp_dash(society_id, anchor.isoformat())
    t0, t1 = _ist_day_bounds(anchor)
    ph = tds = None
    colour_logged = False
    shifts_logged: set = set()
    shifts_total = 3
    with tenant_session(society_id) as db:
        tpl = db.execute(select(ReadingTemplate).where(
            ReadingTemplate.society_id == society_id,
            ReadingTemplate.attrs["form"].astext == "shift_log")).scalars().first()
        if tpl:
            shifts_total = len((tpl.attrs or {}).get("shifts", [])) or 3
            by_id = {it.id: it for it in db.execute(select(ReadingTemplateItem).where(
                ReadingTemplateItem.template_id == tpl.id)).scalars().all()}
            rows = db.execute(select(Reading).where(
                Reading.template_item_id.in_(list(by_id.keys())), Reading.superseded_by.is_(None),
                Reading.taken_at >= t0, Reading.taken_at < t1).order_by(Reading.taken_at)).scalars().all()
            for r in rows:
                it = by_id.get(r.template_item_id)
                m = it.metric if it else None
                sh = (r.attrs or {}).get("shift")
                if sh:
                    shifts_logged.add(str(sh))
                if m == "ph" and r.value is not None:
                    ph = float(r.value)
                elif m == "tds" and r.value is not None:
                    tds = float(r.value)
                elif m == "colour":
                    colour_logged = True

    ph_in_range = (STP_PH_MIN <= ph <= STP_PH_MAX) if ph is not None else None
    tds_ok = (tds <= STP_TDS_MAX) if tds is not None else None
    bypass = s.bypass_kl
    n_shifts = len(shifts_logged)

    exceptions: list[str] = []
    if bypass is not None and bypass > 0:
        exceptions.append(f"Bypass {bypass} KL today")
    if ph_in_range is False:
        exceptions.append(f"pH {ph} out of range")
    if tds_ok is False:
        exceptions.append(f"TDS {tds} ppm high")
    if n_shifts < shifts_total:
        exceptions.append(f"{n_shifts}/{shifts_total} shift logs in")
    status = ("alert" if ph_in_range is False or tds_ok is False
              else "warn" if ((bypass is not None and bypass > 0) or n_shifts < shifts_total) else "ok")

    return StpCardOut(
        status=status, inlet_received_kl=s.received_kl, outlet_used_kl=s.used_kl, bypass_kl=bypass,
        ph=ph, ph_in_range=ph_in_range, tds=tds, tds_ok=tds_ok, colour_logged=colour_logged,
        shifts_logged=n_shifts, shifts_total=shifts_total, exceptions=exceptions,
    )


@router.get("/societies/{society_id}/exec/gas", response_model=GasCardOut,
            dependencies=[Depends(require_exec_view)])
def exec_gas(society_id: UUID, date: str | None = None) -> GasCardOut:
    """GAS status card — manifold pressure, cylinder bank (active vs reserve), purchases today."""
    anchor = date_cls.fromisoformat(date) if date else datetime.now(IST).date()
    g = gas_dash(society_id, anchor.isoformat())
    pressures = [GasPressurePoint(point=p.point, value=p.value, unit=getattr(p, "unit", None) or "kg/cm²")
                 for p in g.pressures]
    pvals = [p.value for p in g.pressures if p.value is not None]
    min_p = min(pvals) if pvals else None
    unit = pressures[0].unit if pressures else "kg/cm²"
    pressure_low = min_p is not None and min_p < GAS_PRESSURE_MIN

    active, standby, full, empty, total = (
        g.grand_active, g.grand_standby, g.grand_full, g.grand_empty, g.grand_total)
    reserve = (standby or 0) + (full or 0) if (standby is not None or full is not None) else None
    reserve_empty = reserve is not None and reserve == 0 and bool(total)

    exceptions: list[str] = []
    if pressure_low:
        exceptions.append(f"Pressure low ({min_p} {unit})")
    if reserve_empty:
        exceptions.append("Reserve bank empty")
    status = "alert" if (reserve_empty or pressure_low) else "ok"

    return GasCardOut(
        status=status, pressures=pressures, min_pressure=min_p, pressure_unit=unit,
        pressure_low=pressure_low, active=active, reserve=reserve, empty=empty, total=total,
        reserve_empty=reserve_empty, purchased_today=g.purchased_today, exceptions=exceptions,
    )


def _hk_glance(society_id: UUID, day) -> GlanceHousekeeping:
    """Housekeeping coverage for the glance — the day's checklist consolidation + plan. Uses the
    latest day's snapshot (fast on week/month); coverage is a same-day concept anyway."""
    from collections import Counter
    cons = get_consolidated(society_id, day)
    tower_groups = [g for g in cons.groups if g.cluster_id]
    towers = [GlanceHkTower(tower=g.name, covered=g.covered, total=g.total,
                            signed_off=(g.verify_status == "verified")) for g in cons.groups]
    with tenant_session(society_id) as db:
        plan = _build_day_plan(db, society_id, day)
        all_items = [*plan.daily, *plan.weekly, *plan.monthly]

        def names(items) -> list[str]:
            cnt = Counter(i.name for i in items if i.included)
            return [f"{nm} ×{c}" if c > 1 else nm for nm, c in cnt.items()]

        open_fixes = db.execute(select(func.count()).select_from(ChecklistObservation)
                                .where(ChecklistObservation.status == "open")).scalar() or 0
    return GlanceHousekeeping(
        planned=sum(1 for i in all_items if i.included), plan_total=len(all_items), frozen=plan.frozen,
        daily=sum(1 for i in plan.daily if i.included), weekly=sum(1 for i in plan.weekly if i.included),
        monthly=sum(1 for i in plan.monthly if i.included),
        spots_covered=sum(g.covered for g in cons.groups), spots_total=sum(g.total for g in cons.groups),
        towers_signed=sum(1 for g in tower_groups if g.verify_status == "verified"),
        towers_total=len(tower_groups), open_fixes=int(open_fixes), towers=towers,
        daily_names=names(plan.daily), weekly_names=names(plan.weekly), monthly_names=names(plan.monthly),
    )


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
    alarm_notes: dict[str, list[str]] = {}
    gas_active = gas_reserve = gas_empty = gas_total = None
    gas_taken = gas_basement = None
    gas_purch: list[float | None] = []
    gas_pvals: list[float] = []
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
                if b.note and b.note not in alarm_notes.setdefault(b.block, []):
                    alarm_notes[b.block].append(b.note)
            else:
                alarm_days.setdefault(b.block, 0)
        ga = gas_dash(society_id, ds)
        if ga.grand_total is not None:   # latest day with a bank snapshot wins (days run oldest→newest)
            gas_active = ga.grand_active
            gas_reserve = (ga.grand_standby or 0) + (ga.grand_full or 0)
            gas_empty = ga.grand_empty
            gas_total = ga.grand_total
            gas_taken = ga.bank_taken_at
        gas_purch.append(ga.purchased_today)
        gas_pvals.extend([p.value for p in ga.pressures if p.value is not None])
        if ga.basement_status:
            gas_basement = ga.basement_status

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
    gas_min_p = min(gas_pvals) if gas_pvals else None
    gas = GlanceGas(
        active=gas_active, reserve=gas_reserve, empty=gas_empty, total=gas_total,
        purchased=_sum(gas_purch), min_pressure=gas_min_p, pressure_unit="kg/cm²",
        pressure_low=(gas_min_p is not None and gas_min_p < GAS_PRESSURE_MIN),
        basement_status=gas_basement, taken_at=gas_taken,
    )
    housekeeping = _hk_glance(society_id, to)
    fire_alarm = [GlanceFireAlarm(block=alarm_name.get(k, k), status=("activated" if v else "normal"), count=v,
                                  note=("; ".join(alarm_notes[k]) if alarm_notes.get(k) else None))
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
        deployment = _deployment(db, days)

    diesel = GlanceDiesel(
        opening=first_open, received=_sum(drecv), consumed=_sum(dcons), closing=last_close,
        per_dg=per_dg, in_dg_sets=in_sets, in_barrels=in_barrels,
    )

    return GlanceOut(
        period=period, from_date=frm.isoformat(), to_date=to.isoformat(), label=label,
        eb=eb, power=power, diesel=diesel, water=water, fire_alarm=fire_alarm, lifts=lifts, stp=stp,
        gas=gas, housekeeping=housekeeping, deployment=deployment,
    )
