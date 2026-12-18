from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel


class TankOut(BaseModel):
    id: UUID            # the tank's location id
    code: str | None
    name: str | None
    service: str
    capacity_kl: Decimal | None
    level_unit: str
    calibration_type: str
    fill_sources: list[str]
    min_reserve_kl: Decimal | None


class TankDetailOut(TankOut):
    cluster_id: UUID | None
    sub_cluster_id: UUID | None
    full_level: Decimal | None
    calibration_points: list
    notes: str | None
    asset_count: int


class TankCreate(BaseModel):
    code: str
    name: str | None = None
    service: str
    capacity_kl: Decimal | None = None
    level_unit: str = "cm"
    fill_sources: list[str] = []


class TankUpdate(BaseModel):
    name: str | None = None
    service: str | None = None
    capacity_kl: Decimal | None = None
    level_unit: str | None = None
    calibration_type: str | None = None
    full_level: Decimal | None = None
    calibration_points: list | None = None
    fill_sources: list[str] | None = None
    min_reserve_kl: Decimal | None = None
    notes: str | None = None


# ── Water dashboard: live stock + persisted daily consumption ──
class TankStockOut(BaseModel):
    id: UUID
    name: str | None
    service: str
    capacity_kl: Decimal | None
    current_kl: Decimal | None
    level_pct: float | None          # current/capacity, 0..100, None if no capacity/reading
    as_of: str | None                # ISO ts of the latest level reading


class ServiceStock(BaseModel):
    service: str
    current_kl: Decimal
    capacity_kl: Decimal
    tanks: list[TankStockOut]


class StockSummary(BaseModel):
    as_of: str | None
    services: list[ServiceStock]
    main_total_kl: Decimal          # municipal + raw + treated + emergency
    main_capacity_kl: Decimal
    main_as_of: str | None = None   # last reading timestamp among main-group tanks
    fire_total_kl: Decimal
    fire_capacity_kl: Decimal
    fire_as_of: str | None = None
    grand_total_kl: Decimal         # all in-scope services
    grand_capacity_kl: Decimal


class ConsumptionDayOut(BaseModel):
    day: str                        # YYYY-MM-DD (opening day)
    t0: str
    t1: str
    opening_kl: Decimal | None
    closing_kl: Decimal | None
    inflow_manjeera: Decimal
    inflow_borewell: Decimal
    inflow_tanker: Decimal
    inflow_total: Decimal
    consumption_kl: Decimal | None
    opening_complete: bool
    closing_complete: bool
    complete: bool                  # both ends complete → trustworthy
    computed_at: str | None
    detail: dict = {}


class RollupPoint(BaseModel):
    period_start: str       # YYYY-MM-DD (Monday for week, 1st for month)
    label: str              # short axis label, e.g. "8 Dec" or "Dec"
    avg_daily_kl: Decimal | None
    total_kl: Decimal
    recv_manjeera: Decimal = Decimal(0)
    recv_borewell: Decimal = Decimal(0)
    recv_tanker: Decimal = Decimal(0)
    recv_total: Decimal = Decimal(0)
    days_counted: int       # complete days contributing
    days_in_period: int


class TodayLive(BaseModel):
    """Running consumption for the current (not-yet-closed) water-day, over the MAIN tanks
    (municipal + raw + treated + emergency; fire excluded): opening carried from the last
    close + water received so far − the current reading."""
    day: str                         # the open water-day D (D 06:30 → D+1 06:30 IST)
    t0: str                          # window start = D 06:30 IST (yesterday's close boundary)
    opening_kl: Decimal | None       # Main stock carried from the last close
    opening_as_of: str | None        # timestamp of the opening reading (shows if it's stale)
    opening_fresh: bool              # opening reading is near the day-open (within FRESH_HOURS)
    inflow_total: Decimal            # water received since t0, so far
    inflow_manjeera: Decimal = Decimal(0)
    inflow_borewell: Decimal = Decimal(0)
    inflow_tanker: Decimal = Decimal(0)
    current_kl: Decimal | None       # latest Main stock reading (current)
    consumption_kl: Decimal | None   # opening + inflow − current (running day's consumption)
    opening_complete: bool           # every Main tank had an opening boundary reading
    current_complete: bool           # every Main tank was re-read within the open window
    as_of: str | None                # latest current-reading timestamp


class WaterDashboardOut(BaseModel):
    stock: StockSummary
    today_live: TodayLive | None           # running consumption since the day's open (06:30)
    consumption: list[ConsumptionDayOut]   # most-recent first (daily table + daily chart)
    avg_daily_kl: Decimal | None           # mean over the complete days in the window
    weekly: list[RollupPoint]              # oldest-first (for the trend chart)
    monthly: list[RollupPoint]             # oldest-first, last 12 months


class CloseDayOut(BaseModel):
    closed: ConsumptionDayOut
    week: RollupPoint | None
    month: RollupPoint | None


class MorningCloseReading(BaseModel):
    location_id: UUID
    value: Decimal                   # the 6:30 Main-tank level (KL)


class MorningClosePayload(BaseModel):
    """The daily 6:30 round over the Main tanks: closes yesterday & opens today."""
    readings: list[MorningCloseReading]
    reader: str | None = None


class MorningCloseOut(BaseModel):
    closed: ConsumptionDayOut        # yesterday, now closed off these 6:30 levels
    week: RollupPoint | None
    month: RollupPoint | None
    today_live: TodayLive            # today, now opened off the same 6:30 levels
    readings_recorded: int
    recalculated: bool = False       # true when this overwrote an earlier 6:30 round today


class MorningRoundTank(BaseModel):
    location_id: UUID
    name: str | None
    service: str
    value: Decimal | None            # the recorded 06:30 level (KL) for today, None if not recorded


class MorningRoundOut(BaseModel):
    """Today's recorded 06:30 Main-tank round — so the calibrate form can pre-fill the
    already-calibrated levels (not the live current reading) when recalibrating."""
    t0: str                          # today 06:30 IST (the round's boundary)
    recorded: bool                   # today's 06:30 round already exists
    tanks: list[MorningRoundTank]


class HourPoint(BaseModel):
    hour: str                        # ISO-8601 start of the hour bucket (IST)
    label: str                       # short "HH:00" label for the axis
    consumption_kl: float            # main-tank consumption in this hour (>=0)
    inflow_kl: float                 # water received in this hour (for an optional overlay)
    estimated: bool                  # true when averaged across a gap with no reading


class HourlyTrendOut(BaseModel):
    as_of: str
    hours: list[HourPoint]           # rolling last N hours, oldest first
    peak_kl: float                   # max hourly consumption in the window (for scaling)
    total_kl: float                  # summed consumption across the window
