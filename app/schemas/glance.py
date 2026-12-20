from __future__ import annotations

from pydantic import BaseModel


class GlanceEB(BaseModel):
    kva_recorded: float | None          # peak max-demand over the period
    flats_units: float | None
    common_units: float | None
    total_units: float | None


class GlancePower(BaseModel):
    had_failure: bool
    outage_minutes: float | None
    dg_running_hours: float | None      # = outage duration (DG runs the window)
    dg_units: float | None


class GlanceDGDiesel(BaseModel):
    name: str
    litres: float | None


class GlanceDiesel(BaseModel):
    opening: float | None
    received: float | None
    consumed: float | None
    closing: float | None
    per_dg: list[GlanceDGDiesel]
    in_dg_sets: float | None
    in_barrels: float | None


class GlanceFireTank(BaseModel):
    block: str
    kl: float | None


class GlanceWater(BaseModel):
    previous_stock: float | None
    manjeera_received: float | None
    borewell_received: float | None
    tanker_received: float | None
    present_stock: float | None
    total_consumption: float | None
    fire_tanks: list[GlanceFireTank]


class GlanceFireAlarm(BaseModel):
    block: str
    status: str                 # normal | activated | unknown (day); for a period, see count
    count: int = 0              # number of days with an activation over the period
    note: str | None = None     # activation detail (floor/flat); joined over the period


class GlanceLifts(BaseModel):
    passenger_working: int | None
    passenger_total: int | None
    service_working: int | None
    service_total: int | None


class GlanceStp(BaseModel):
    inlet_received: float | None
    outlet_used: float | None
    bypass: float | None


class GlanceHkTower(BaseModel):
    tower: str
    covered: int = 0
    total: int = 0
    signed_off: bool = False


class GlanceHousekeeping(BaseModel):
    """Housekeeping checklist coverage for the glance period. Per-day for a single day; for a
    period, spots/tower coverage are summed and the plan + sign-off are the latest day's snapshot."""
    planned: int | None = None       # activities included in the plan
    plan_total: int | None = None    # activities available
    frozen: bool = False
    daily: int | None = None
    weekly: int | None = None
    monthly: int | None = None
    spots_covered: int | None = None
    spots_total: int | None = None
    towers_signed: int | None = None   # towers a supervisor signed off (supervision)
    towers_total: int | None = None
    open_fixes: int | None = None
    towers: list[GlanceHkTower] = []
    daily_names: list[str] = []
    weekly_names: list[str] = []
    monthly_names: list[str] = []


class GlanceGas(BaseModel):
    """Gas bank + manifold for the glance period. Cylinder counts are the latest snapshot in the
    range; `purchased` is summed over the range; `min_pressure` is the lowest point seen."""
    active: int | None = None        # cylinders in use
    reserve: int | None = None       # standby + full (ready)
    empty: int | None = None
    total: int | None = None
    purchased: float | None = None   # cylinders purchased over the period
    min_pressure: float | None = None
    pressure_unit: str = "kg/cm²"
    pressure_low: bool = False
    basement_status: str | None = None   # OK | Issue | None
    taken_at: str | None = None


class GlanceDeployLine(BaseModel):
    """One department's staff deployment for the glance period. For a single day `present`/`short`
    are that day's; for a week/month `present` is the average over the days a sheet was filled."""
    department: str
    label: str
    agreed: int
    present: int | None         # day's crew (single day) or avg over filled days (period)
    short: int | None
    days_filled: int            # days in the range that had a deployment sheet
    days_total: int
    tracked: bool               # False = reference-only (no fill template, e.g. Mgmt)


class GlanceDeployment(BaseModel):
    lines: list[GlanceDeployLine]
    total_agreed: int
    total_present: int | None


class ElectricityOutage(BaseModel):
    off_at: str | None = None            # power off (start)
    on_at: str | None = None             # power back (end); None = still off
    minutes: float | None = None         # outage duration


class ElectricityCardOut(BaseModel):
    """Executive-dashboard ELECTRICITY status card: grid-vs-DG now, today's peak demand,
    yesterday's closed units, today's power cuts (with start/end/duration), and diesel cover."""
    status: str = "ok"                   # ok | warn | alert (RAG)
    on_dg_now: bool = False              # an outage is in progress (DG running)
    dg_since: str | None = None          # off_at of the ongoing outage
    max_demand_kva: float | None = None  # today's peak max-demand
    units_label: str = ""                # label of the units day (yesterday)
    total_units: float | None = None     # yesterday's total units (closed)
    common_units: float | None = None    # yesterday's common-area units
    outage_count_today: int = 0
    outage_minutes_today: float | None = None
    outages_today: list[ElectricityOutage] = []   # each cut: start → end + duration
    diesel_closing_l: float | None = None
    diesel_days_cover: float | None = None   # closing ÷ recent avg daily consumption
    diesel_low: bool = False
    exceptions: list[str] = []           # short alert lines for the card


class FireTankLevel(BaseModel):
    block: str
    kl: float | None = None
    reserve_kl: float | None = None
    low: bool = False


class FireCardOut(BaseModel):
    """Executive-dashboard FIRE status card."""
    status: str = "ok"
    pump_rooms_checked: int = 0
    pump_rooms_total: int = 0
    pump_rooms_missing: list[str] = []
    tanks: list[FireTankLevel] = []
    min_tank_kl: float | None = None
    tank_low: bool = False
    alarms_active_today: int = 0
    alarm_blocks: list[str] = []
    extinguisher_check_done: bool | None = None   # monthly extinguisher checklist done this month
    exceptions: list[str] = []


class StpCardOut(BaseModel):
    """Executive-dashboard STP status card."""
    status: str = "ok"
    inlet_received_kl: float | None = None
    outlet_used_kl: float | None = None
    bypass_kl: float | None = None
    ph: float | None = None
    ph_in_range: bool | None = None
    tds: float | None = None
    tds_ok: bool | None = None
    colour_logged: bool = False
    shifts_logged: int = 0
    shifts_total: int = 3
    exceptions: list[str] = []


class GasPressurePoint(BaseModel):
    point: str
    value: float | None = None
    unit: str = "kg/cm²"


class GasCardOut(BaseModel):
    """Executive-dashboard GAS status card."""
    status: str = "ok"
    pressures: list[GasPressurePoint] = []
    min_pressure: float | None = None
    pressure_unit: str = "kg/cm²"
    pressure_low: bool = False
    active: int | None = None
    reserve: int | None = None     # standby + full cylinders
    empty: int | None = None
    total: int | None = None
    reserve_empty: bool = False
    purchased_today: float | None = None
    exceptions: list[str] = []


class GlanceOut(BaseModel):
    period: str                 # today | yesterday | week | month
    from_date: str
    to_date: str
    label: str
    eb: GlanceEB
    power: GlancePower
    diesel: GlanceDiesel
    water: GlanceWater
    fire_alarm: list[GlanceFireAlarm]
    lifts: GlanceLifts
    stp: GlanceStp
    gas: GlanceGas
    housekeeping: GlanceHousekeeping
    deployment: GlanceDeployment
