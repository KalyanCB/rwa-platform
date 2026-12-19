"""Water topology — tanks. A tank is a location(type=tank) + tank_detail; stock/levels
are NOT here (they come from the readings stream). CRUD + list for the tank onboarding UI,
plus the water dashboard (live stock) and persisted daily consumption balance."""
from datetime import date as date_, datetime, time, timedelta, timezone
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, text

from app.auth.deps import require_close_day, require_console, require_water_view
from app.db.session import tenant_session
from app.models import (
    Asset,
    Location,
    LocationType,
    Reading,
    ReadingLog,
    SubCluster,
    TankDetail,
    WaterConsumptionDaily,
    WaterConsumptionRollup,
)
from app.schemas.water import (
    CloseDayOut,
    ConsumptionDayOut,
    HourlyTrendOut,
    HourPoint,
    MorningCloseOut,
    MorningClosePayload,
    MorningRoundOut,
    MorningRoundTank,
    RollupPoint,
    ServiceStock,
    StockSummary,
    TankCreate,
    TankDetailOut,
    TankOut,
    TankStockOut,
    TankUpdate,
    TodayLive,
    WaterDashboardOut,
)

router = APIRouter(dependencies=[Depends(require_console)])
# Water reports/dashboard — own auth per route (view = water:view; close = AFM and above).
report_router = APIRouter(tags=["water"])

# ── Water balance config ──
IST = ZoneInfo("Asia/Kolkata")
WATER_DAY_BOUNDARY = time(6, 30)          # the daily 06:30 reading round (IST)
SCOPE_SERVICES = ("municipal", "raw", "treated", "fire", "emergency")   # stock display (incl. Fire)
MAIN_SERVICES = ("municipal", "raw", "treated", "emergency")   # Emergency (E1) counts in the Main total
# Consumption (daily balance + live today) is over the MAIN tanks only — Fire is a static reserve,
# not daily-consumed, so it's excluded from every consumption figure (kept in the stock display).
CONSUMPTION_SERVICES = MAIN_SERVICES
FRESH_HOURS = 20                           # a boundary reading must be within this of the boundary
D0 = Decimal("0")


def _window(day: date_) -> tuple[datetime, datetime]:
    """UTC [t0, t1) for water-day `day`: day 06:30 IST → day+1 06:30 IST."""
    t0 = datetime.combine(day, WATER_DAY_BOUNDARY, tzinfo=IST)
    t1 = datetime.combine(day + timedelta(days=1), WATER_DAY_BOUNDARY, tzinfo=IST)
    return t0.astimezone(timezone.utc), t1.astimezone(timezone.utc)


def _last_completed_day() -> date_:
    """The most recent water-day whose window has fully closed (its D+1 06:30 has passed)."""
    now = datetime.now(IST)
    today = now.date()
    if now.time() >= WATER_DAY_BOUNDARY:   # today's 06:30 passed → window (yesterday→today) closed
        return today - timedelta(days=1)
    return today - timedelta(days=2)


def _scope_rows(db) -> list[dict]:
    """In-scope tanks: location_id, name, service, capacity_kl, display_order."""
    rows = db.execute(
        text(
            """
            SELECT td.location_id AS id, l.name, td.service, td.capacity_kl, l.display_order AS ord
            FROM tank_detail td JOIN locations l ON l.id = td.location_id
            WHERE td.service = ANY(:svc)
            ORDER BY td.service, l.display_order, l.name
            """
        ),
        {"svc": list(SCOPE_SERVICES)},
    ).mappings().all()
    return [dict(r) for r in rows]


def _levels_at(db, ids: list[UUID], at: datetime | None) -> dict[UUID, dict]:
    """Level (KL) per tank at a boundary: the reading immediately BEFORE `at` (carry-forward —
    the last known value stands until re-read), so a day can close off the nearest prior round
    even if it isn't within FRESH_HOURS. With at=None, the latest reading overall. Staleness is
    reported separately (see _compute_day.detail), not used to drop the value."""
    if not ids:
        return {}
    sql = """
        SELECT DISTINCT ON (r.location_id) r.location_id AS id, r.value, r.taken_at
        FROM readings r
        WHERE r.metric='level' AND r.superseded_by IS NULL AND r.value IS NOT NULL
          AND r.location_id = ANY(:ids)
    """
    params: dict = {"ids": ids}
    if at is not None:
        sql += " AND r.taken_at <= :at"
        params["at"] = at
    sql += " ORDER BY r.location_id, r.taken_at DESC"
    return {r["id"]: {"value": r["value"], "taken_at": r["taken_at"]} for r in db.execute(text(sql), params).mappings()}


def _inflows(db, t0: datetime, t1: datetime) -> dict[str, Decimal]:
    """Water received in (t0, t1] by source, from inlet readings' attrs.volume.

    A reading's stored `volume` is (end − start). The very first reading on a meter — or
    any reading captured before its start could be chained — has a null volume, which a plain
    SUM silently drops (the water goes into the tanks but is never credited as inflow). To
    avoid that, a null volume is reconstructed from the previous non-superseded reading on the
    same meter (its value), or failing that from the reading's own stored `start`. When the
    stored volume is present it is used unchanged, so this never alters correct data.

    A long fill may carry a receiving window `recv_start`/`recv_end` (IST ISO-8601) in attrs.
    When both are present the volume is spread uniformly over that span, and only the fraction
    overlapping (t0, t1] is credited here — so a fill that straddles the water-day / hourly
    boundary is apportioned by time instead of dumped into one bucket. Without the window a
    reading stays a point event credited at `taken_at` (back-compatible)."""
    rows = db.execute(
        text(
            """
            WITH seq AS (
                -- source = the meter asset's water_source tag when present,
                -- else the legacy attrs.source_type string (back-compatible).
                SELECT COALESCE(lower(a.attrs->>'water_source'),
                                lower(r.attrs->>'source_type'))             AS src,
                       r.taken_at,
                       r.value,
                       (r.attrs->>'volume')::numeric                        AS vol,
                       (r.attrs->>'start')::numeric                         AS start,
                       r.attrs->>'recv_start'                               AS rs,
                       r.attrs->>'recv_end'                                 AS re,
                       LAG(r.value) OVER (PARTITION BY r.template_item_id
                                          ORDER BY r.taken_at)              AS prev_val
                FROM readings r
                LEFT JOIN assets a ON a.id = r.asset_id
                WHERE r.superseded_by IS NULL
                  AND (r.attrs ? 'source_type' OR a.attrs ? 'water_source')
            )
            SELECT src, taken_at, rs, re,
                   COALESCE(vol, value - COALESCE(prev_val, start)) AS vol
            FROM seq
            WHERE src IS NOT NULL
            """
        )
    ).mappings().all()
    out: dict[str, Decimal] = {}
    for r in rows:
        vol = Decimal(str(r["vol"] or 0))
        if vol == 0:
            continue
        src = r["src"]
        rs, re = r["rs"], r["re"]
        if rs and re:
            try:
                s, e = datetime.fromisoformat(rs), datetime.fromisoformat(re)
            except ValueError:
                s = e = None
            if s and e and e > s:
                span = (e - s).total_seconds()
                lo, hi = max(s, t0), min(e, t1)
                overlap = (hi - lo).total_seconds()
                if overlap > 0:
                    out[src] = out.get(src, D0) + vol * Decimal(str(overlap / span))
                continue
        ta = r["taken_at"]
        if t0 < ta <= t1:
            out[src] = out.get(src, D0) + vol
    return out


def _stock_summary(db) -> StockSummary:
    scope = _scope_rows(db)
    ids = [r["id"] for r in scope]
    latest = _levels_at(db, ids, None)
    as_of_max: datetime | None = None
    by_service: dict[str, list[TankStockOut]] = {s: [] for s in SCOPE_SERVICES}
    for r in scope:
        lv = latest.get(r["id"])
        cur = lv["value"] if lv else None
        ts = lv["taken_at"] if lv else None
        if ts and (as_of_max is None or ts > as_of_max):
            as_of_max = ts
        cap = r["capacity_kl"]
        pct = float(min(cur / cap, Decimal(1)) * 100) if (cur is not None and cap) else None
        by_service.setdefault(r["service"], []).append(
            TankStockOut(id=r["id"], name=r["name"], service=r["service"], capacity_kl=cap,
                         current_kl=cur, level_pct=pct, as_of=ts.isoformat() if ts else None)
        )
    services: list[ServiceStock] = []
    for s in SCOPE_SERVICES:
        tanks = by_service.get(s, [])
        cur_sum = sum((t.current_kl or D0 for t in tanks), D0)
        cap_sum = sum((t.capacity_kl or D0 for t in tanks), D0)
        services.append(ServiceStock(service=s, current_kl=cur_sum, capacity_kl=cap_sum, tanks=tanks))
    main_cur = sum((x.current_kl for x in services if x.service in MAIN_SERVICES), D0)
    main_cap = sum((x.capacity_kl for x in services if x.service in MAIN_SERVICES), D0)
    fire_cur = sum((x.current_kl for x in services if x.service == "fire"), D0)
    fire_cap = sum((x.capacity_kl for x in services if x.service == "fire"), D0)
    grand_cur = sum((x.current_kl for x in services), D0)
    grand_cap = sum((x.capacity_kl for x in services), D0)

    def _grp_as_of(svcs: set[str]) -> datetime | None:
        tss = [latest[r["id"]]["taken_at"] for r in scope if r["service"] in svcs and r["id"] in latest]
        return max(tss) if tss else None
    main_as_of = _grp_as_of(set(MAIN_SERVICES))
    fire_as_of = _grp_as_of({"fire"})
    return StockSummary(
        as_of=as_of_max.isoformat() if as_of_max else None, services=services,
        main_total_kl=main_cur, main_capacity_kl=main_cap,
        main_as_of=main_as_of.isoformat() if main_as_of else None,
        fire_total_kl=fire_cur, fire_capacity_kl=fire_cap,
        fire_as_of=fire_as_of.isoformat() if fire_as_of else None,
        grand_total_kl=grand_cur, grand_capacity_kl=grand_cap,
    )


def _today_live(db) -> TodayLive:
    """Running consumption for the current, still-open water-day over the MAIN tanks only
    (fire excluded): opening carried from the last close + water received since 06:30 − the
    current reading. Mirrors _compute_day but with the closing boundary set to 'now' and
    'current' = the latest reading (not a fixed window end). `opening_fresh` tells the UI
    whether the opening is a real day-open reading or an old value carried across a gap."""
    open_day = _last_completed_day() + timedelta(days=1)   # the day whose 06:30 window is still open
    t0, t1 = _window(open_day)
    now = min(datetime.now(timezone.utc), t1)
    scope = [r for r in _scope_rows(db) if r["service"] in CONSUMPTION_SERVICES]  # Main tanks only (today)
    ids = [r["id"] for r in scope]
    opening = _levels_at(db, ids, t0)        # carry-forward from the last close
    current = _levels_at(db, ids, None)      # latest overall = current reading
    inflow = _inflows(db, t0, now)           # received so far today (feeds the main tanks)
    open_kl = sum((v["value"] for v in opening.values()), D0)
    cur_kl = sum((v["value"] for v in current.values()), D0)
    in_manj, in_bore, in_tank = inflow.get("manjeera", D0), inflow.get("borewell", D0), inflow.get("tanker", D0)
    in_total = in_manj + in_bore + in_tank
    opening_complete = len(opening) == len(ids) and len(ids) > 0
    # opening is "fresh" only if every tank's opening reading is within FRESH_HOURS before the
    # day-open (else it's carried across a gap — the figure spans more than today).
    fresh_t0 = t0 - timedelta(hours=FRESH_HOURS)
    opening_fresh = opening_complete and all(v["taken_at"] >= fresh_t0 for v in opening.values())
    # "current" is complete only if every tank was re-read within the open window
    current_complete = len(ids) > 0 and all(
        (lv := current.get(i)) is not None and lv["taken_at"] > t0 for i in ids
    )
    opening_as_of = max((v["taken_at"] for v in opening.values()), default=None)
    as_of = max((v["taken_at"] for v in current.values()), default=None)
    consumption = (open_kl + in_total - cur_kl) if (opening or current or in_total) else None
    return TodayLive(
        day=open_day.isoformat(), t0=t0.isoformat(),
        opening_kl=open_kl if opening else None,
        opening_as_of=opening_as_of.isoformat() if opening_as_of else None,
        opening_fresh=opening_fresh, inflow_total=in_total,
        inflow_manjeera=in_manj, inflow_borewell=in_bore, inflow_tanker=in_tank,
        current_kl=cur_kl if current else None, consumption_kl=consumption,
        opening_complete=opening_complete, current_complete=current_complete,
        as_of=as_of.isoformat() if as_of else None,
    )


def _compute_day(db, society_id: UUID, day: date_) -> WaterConsumptionDaily:
    """Compute the water balance for `day` and upsert the persisted row. Scope = Main tanks only
    (Fire excluded — it's a static reserve, not daily-consumed)."""
    t0, t1 = _window(day)
    scope = [r for r in _scope_rows(db) if r["service"] in CONSUMPTION_SERVICES]
    ids = [r["id"] for r in scope]
    names = {r["id"]: r["name"] for r in scope}
    svc_of = {r["id"]: r["service"] for r in scope}

    opening = _levels_at(db, ids, t0)
    closing = _levels_at(db, ids, t1)
    inflow = _inflows(db, t0, t1)

    def _sum(d: dict) -> Decimal:
        return sum((v["value"] for v in d.values()), D0)

    open_kl, close_kl = _sum(opening), _sum(closing)
    in_manj = inflow.get("manjeera", D0)
    in_bore = inflow.get("borewell", D0)
    in_tank = inflow.get("tanker", D0)
    in_total = in_manj + in_bore + in_tank
    open_complete = len(opening) == len(ids) and len(ids) > 0
    close_complete = len(closing) == len(ids) and len(ids) > 0
    consumption = (open_kl + in_total - close_kl)

    def _by_service(d: dict) -> dict[str, float]:
        agg: dict[str, Decimal] = {}
        for lid, v in d.items():
            agg[svc_of[lid]] = agg.get(svc_of[lid], D0) + v["value"]
        return {k: float(val) for k, val in agg.items()}

    fresh_t0, fresh_t1 = t0 - timedelta(hours=FRESH_HOURS), t1 - timedelta(hours=FRESH_HOURS)
    detail = {
        "scope": list(CONSUMPTION_SERVICES),
        "by_service_opening": _by_service(opening),
        "by_service_closing": _by_service(closing),
        "missing_opening": [names[i] for i in ids if i not in opening],
        "missing_closing": [names[i] for i in ids if i not in closing],
        # carried from a reading older than FRESH_HOURS before the boundary (informational)
        "stale_opening": [names[i] for i, v in opening.items() if v["taken_at"] < fresh_t0],
        "stale_closing": [names[i] for i, v in closing.items() if v["taken_at"] < fresh_t1],
    }

    row = db.scalar(
        select(WaterConsumptionDaily).where(
            WaterConsumptionDaily.society_id == society_id, WaterConsumptionDaily.day == day
        )
    )
    if row is None:
        row = WaterConsumptionDaily(society_id=society_id, day=day, t0=t0, t1=t1)
        db.add(row)
    row.t0, row.t1 = t0, t1
    row.opening_kl = open_kl if opening else None
    row.closing_kl = close_kl if closing else None
    row.inflow_manjeera, row.inflow_borewell, row.inflow_tanker = in_manj, in_bore, in_tank
    row.inflow_total = in_total
    row.consumption_kl = consumption if (opening or closing or in_total) else None
    row.opening_complete, row.closing_complete = open_complete, close_complete
    row.computed_at = datetime.now(timezone.utc)
    row.detail = detail
    db.flush()
    return row


def _row_out(r: WaterConsumptionDaily) -> ConsumptionDayOut:
    return ConsumptionDayOut(
        day=r.day.isoformat(), t0=r.t0.isoformat(), t1=r.t1.isoformat(),
        opening_kl=r.opening_kl, closing_kl=r.closing_kl,
        inflow_manjeera=r.inflow_manjeera, inflow_borewell=r.inflow_borewell,
        inflow_tanker=r.inflow_tanker, inflow_total=r.inflow_total,
        consumption_kl=r.consumption_kl, opening_complete=r.opening_complete,
        closing_complete=r.closing_complete, complete=r.opening_complete and r.closing_complete,
        computed_at=r.computed_at.isoformat() if r.computed_at else None, detail=r.detail or {},
    )


# ── Weekly / monthly rollups (avg daily consumption), calibrated from the daily rows ──
def _week_start(d: date_) -> date_:
    return d - timedelta(days=d.weekday())           # Monday


def _month_start(d: date_) -> date_:
    return d.replace(day=1)


def _period_end(grain: str, start: date_) -> date_:
    if grain == "week":
        return start + timedelta(days=7)
    y, m = start.year, start.month
    return date_(y + 1, 1, 1) if m == 12 else date_(y, m + 1, 1)


def _rollup_label(grain: str, start: date_) -> str:
    if grain == "week":
        return start.strftime("%-d %b")
    return start.strftime("%b")


def _recompute_rollup(db, society_id: UUID, grain: str, start: date_) -> WaterConsumptionRollup:
    """Average daily consumption over the COMPLETE daily rows in the period, stored."""
    end = _period_end(grain, start)
    agg = db.execute(
        text(
            """
            SELECT COUNT(*) FILTER (WHERE opening_complete AND closing_complete) AS n_complete,
                   COALESCE(SUM(consumption_kl) FILTER (WHERE opening_complete AND closing_complete), 0) AS total,
                   COALESCE(SUM(inflow_manjeera), 0) AS manj,
                   COALESCE(SUM(inflow_borewell), 0) AS bore,
                   COALESCE(SUM(inflow_tanker), 0) AS tank
            FROM water_consumption_daily
            WHERE society_id = :sid AND day >= :a AND day < :b
            """
        ),
        {"sid": str(society_id), "a": start, "b": end},
    ).mappings().one()
    n = int(agg["n_complete"] or 0)
    total = Decimal(str(agg["total"] or 0))
    avg = (total / n) if n else None

    row = db.scalar(
        select(WaterConsumptionRollup).where(
            WaterConsumptionRollup.society_id == society_id,
            WaterConsumptionRollup.grain == grain,
            WaterConsumptionRollup.period_start == start,
        )
    )
    if row is None:
        row = WaterConsumptionRollup(society_id=society_id, grain=grain, period_start=start)
        db.add(row)
    row.avg_daily_kl = avg
    row.total_kl = total
    row.recv_manjeera = Decimal(str(agg["manj"] or 0))
    row.recv_borewell = Decimal(str(agg["bore"] or 0))
    row.recv_tanker = Decimal(str(agg["tank"] or 0))
    row.days_counted = n
    row.days_in_period = (min(end, date_.today() + timedelta(days=1)) - start).days
    row.computed_at = datetime.now(timezone.utc)
    db.flush()
    return row


def _month_add(d: date_, delta: int) -> date_:
    m = d.month - 1 + delta
    return date_(d.year + m // 12, m % 12 + 1, 1)


def _recompute_rollups_horizon(db, society_id: UUID, weeks: int = 12, months: int = 12) -> None:
    """Refresh the week & month rollups the charts display (from the stored daily rows)."""
    last = _last_completed_day()
    ws0, ms0 = _week_start(last), _month_start(last)
    for i in range(weeks):
        _recompute_rollup(db, society_id, "week", ws0 - timedelta(weeks=i))
    for i in range(months):
        _recompute_rollup(db, society_id, "month", _month_add(ms0, -i))


def _rollup_point(r: WaterConsumptionRollup):
    from app.schemas.water import RollupPoint
    return RollupPoint(
        period_start=r.period_start.isoformat(), label=_rollup_label(r.grain, r.period_start),
        avg_daily_kl=r.avg_daily_kl, total_kl=r.total_kl,
        recv_manjeera=r.recv_manjeera, recv_borewell=r.recv_borewell, recv_tanker=r.recv_tanker,
        recv_total=(r.recv_manjeera + r.recv_borewell + r.recv_tanker),
        days_counted=r.days_counted, days_in_period=r.days_in_period,
    )


def _rollups(db, society_id: UUID, grain: str, limit: int) -> list:
    rows = db.scalars(
        select(WaterConsumptionRollup)
        .where(WaterConsumptionRollup.society_id == society_id, WaterConsumptionRollup.grain == grain)
        .order_by(WaterConsumptionRollup.period_start.desc())
        .limit(limit)
    ).all()
    return [_rollup_point(r) for r in reversed(rows)]   # oldest-first for charts


def _avg_complete(rows: list[WaterConsumptionDaily]) -> Decimal | None:
    done = [r.consumption_kl for r in rows if r.opening_complete and r.closing_complete and r.consumption_kl is not None]
    return (sum(done, D0) / len(done)) if done else None


SERVICES = {"raw", "treated", "municipal", "emergency", "flushing", "fire", "drinking", "stp", "dewatering"}
CALIBRATION = {"none", "linear", "chart"}
FILL_SOURCES = {"board", "borewell", "tanker", "wtp", "e1pump", "transfer"}


def _validate(service=None, calibration_type=None, fill_sources=None):
    if service is not None and service not in SERVICES:
        raise HTTPException(status_code=422, detail=f"service must be one of {sorted(SERVICES)}")
    if calibration_type is not None and calibration_type not in CALIBRATION:
        raise HTTPException(status_code=422, detail=f"calibration_type must be one of {sorted(CALIBRATION)}")
    if fill_sources is not None:
        bad = set(fill_sources) - FILL_SOURCES
        if bad:
            raise HTTPException(status_code=422, detail=f"unknown fill_sources: {sorted(bad)}")


def _tank_type_id(db) -> UUID:
    tid = db.scalar(select(LocationType.id).where(LocationType.code == "tank"))
    if tid is None:
        raise HTTPException(status_code=409, detail="society has no 'tank' location type")
    return tid


def _tank_out(loc: Location, td: TankDetail) -> TankOut:
    return TankOut(
        id=loc.id, code=loc.code, name=loc.name, service=td.service, capacity_kl=td.capacity_kl,
        level_unit=td.level_unit, calibration_type=td.calibration_type,
        fill_sources=td.fill_sources or [], min_reserve_kl=td.min_reserve_kl,
    )


@router.get("/societies/{society_id}/tanks", response_model=list[TankOut])
def list_tanks(society_id: UUID, sub_cluster_id: UUID | None = None) -> list[TankOut]:
    with tenant_session(society_id) as db:
        stmt = select(Location, TankDetail).join(TankDetail, TankDetail.location_id == Location.id)
        if sub_cluster_id is not None:
            stmt = stmt.where(Location.sub_cluster_id == sub_cluster_id)
        stmt = stmt.order_by(Location.display_order)
        return [_tank_out(loc, td) for loc, td in db.execute(stmt).all()]


@router.get("/societies/{society_id}/tanks/{location_id}", response_model=TankDetailOut)
def get_tank(society_id: UUID, location_id: UUID) -> TankDetailOut:
    with tenant_session(society_id) as db:
        loc = db.get(Location, location_id)
        td = db.scalar(select(TankDetail).where(TankDetail.location_id == location_id))
        if loc is None or td is None:
            raise HTTPException(status_code=404, detail="tank not found")
        n = db.scalar(select(func.count()).select_from(Asset).where(Asset.location_id == location_id)) or 0
        base = _tank_out(loc, td)
        return TankDetailOut(
            **base.model_dump(), cluster_id=loc.cluster_id, sub_cluster_id=loc.sub_cluster_id,
            full_level=td.full_level, calibration_points=td.calibration_points or [], notes=td.notes, asset_count=n,
        )


@router.post("/societies/{society_id}/sub-clusters/{sub_cluster_id}/tanks", response_model=TankOut, status_code=201)
def create_tank(society_id: UUID, sub_cluster_id: UUID, payload: TankCreate) -> TankOut:
    _validate(service=payload.service, fill_sources=payload.fill_sources)
    with tenant_session(society_id) as db:
        sub = db.get(SubCluster, sub_cluster_id)
        if sub is None:
            raise HTTPException(status_code=404, detail="sub-cluster not found")
        tank_type = _tank_type_id(db)
        n = db.scalar(select(func.count()).select_from(Location).where(Location.sub_cluster_id == sub_cluster_id)) or 0
        loc = Location(
            society_id=society_id, type_id=tank_type, cluster_id=sub.cluster_id, sub_cluster_id=sub_cluster_id,
            code=payload.code.strip(), name=(payload.name or payload.code).strip(),
            position_index=n, display_order=n,
        )
        db.add(loc)
        db.flush()
        td = TankDetail(
            society_id=society_id, location_id=loc.id, service=payload.service,
            capacity_kl=payload.capacity_kl, level_unit=payload.level_unit, fill_sources=payload.fill_sources,
        )
        db.add(td)
        db.flush()
        return _tank_out(loc, td)


@router.patch("/societies/{society_id}/tanks/{location_id}", response_model=TankOut)
def update_tank(society_id: UUID, location_id: UUID, payload: TankUpdate) -> TankOut:
    data = payload.model_dump(exclude_unset=True)
    _validate(service=data.get("service"), calibration_type=data.get("calibration_type"),
              fill_sources=data.get("fill_sources"))
    with tenant_session(society_id) as db:
        loc = db.get(Location, location_id)
        td = db.scalar(select(TankDetail).where(TankDetail.location_id == location_id))
        if loc is None or td is None:
            raise HTTPException(status_code=404, detail="tank not found")
        if "name" in data:
            loc.name = data.pop("name")
        for k, v in data.items():
            setattr(td, k, v)
        db.flush()
        return _tank_out(loc, td)


def _ensure_days(db, society_id: UUID, days: int) -> list[WaterConsumptionDaily]:
    """Return the last `days` water-days (most-recent first), computing/refreshing any that
    aren't saved or are still incomplete; then calibrate the weekly/monthly rollups."""
    last = _last_completed_day()
    wanted = [last - timedelta(days=i) for i in range(days)]
    existing = {
        r.day: r
        for r in db.scalars(
            select(WaterConsumptionDaily).where(
                WaterConsumptionDaily.society_id == society_id,
                WaterConsumptionDaily.day >= wanted[-1],
                WaterConsumptionDaily.day <= wanted[0],
            )
        )
    }
    rows = []
    for d in wanted:
        r = existing.get(d)
        if r is None or not (r.opening_complete and r.closing_complete):
            r = _compute_day(db, society_id, d)
        rows.append(r)
    _recompute_rollups_horizon(db, society_id, weeks=12, months=12)
    return rows


@report_router.get(
    "/societies/{society_id}/water/dashboard",
    response_model=WaterDashboardOut,
    dependencies=[Depends(require_water_view)],
)
def water_dashboard(society_id: UUID, days: int = Query(30, ge=1, le=120)) -> WaterDashboardOut:
    """Live current stock + persisted daily consumption (last `days`, for the table and the
    daily chart) + weekly and 12-month average-daily rollups for the trend charts."""
    with tenant_session(society_id) as db:
        stock = _stock_summary(db)
        rows = _ensure_days(db, society_id, days)
        return WaterDashboardOut(
            stock=stock,
            today_live=_today_live(db),
            consumption=[_row_out(r) for r in rows],
            avg_daily_kl=_avg_complete(rows),
            weekly=_rollups(db, society_id, "week", 12),
            monthly=_rollups(db, society_id, "month", 12),
        )


def _hourly_trend(db, hours_back: int = 24) -> HourlyTrendOut:
    """Rolling hourly consumption over the MAIN tanks for the last `hours_back` hours.

    Levels are read at discrete times, so we take the total main-tank level at each round,
    and for every pair of consecutive rounds compute net use = (level_start − level_end) +
    inflow_received, then spread that evenly across the hours the pair spans. Hours with no
    reading of their own are therefore *averaged* across the gap (flagged `estimated`). A tank
    refill nets out against its inflow; residual measurement noise is clamped to >= 0.

    Carry-forward netting: a long fill's recorded receiving window (recv_start/recv_end) can
    lag the level readings that actually captured the rise — the level climbs in one pair with
    no inflow credited (net < 0), then the inflow is credited in a later pair whose level is
    already flat (net ≈ inflow), which would show as a phantom consumption spike at the receipt
    hour. So an unexplained level-rise (negative net) is carried forward and used to cancel that
    later over-credited inflow, keeping the fill netted against its own rise across the gap."""
    now = datetime.now(IST)
    end = now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)  # include current hour
    start = end - timedelta(hours=hours_back)
    scope = [r for r in _scope_rows(db) if r["service"] in CONSUMPTION_SERVICES]
    ids = [r["id"] for r in scope]
    cons = [0.0] * hours_back
    inf = [0.0] * hours_back
    est = [False] * hours_back
    if ids:
        # All main-tank level readings from a bit before the window (to anchor the first hour).
        rows = db.execute(text(
            """
            SELECT location_id, value, taken_at FROM readings
            WHERE metric='level' AND superseded_by IS NULL AND value IS NOT NULL
              AND location_id = ANY(:ids) AND taken_at <= :end AND taken_at >= :lb
            ORDER BY taken_at
            """
        ), {"ids": ids, "end": end, "lb": start - timedelta(hours=hours_back)}).mappings().all()
        by_t: dict = {}
        for r in rows:
            by_t.setdefault(r["taken_at"], {})[r["location_id"]] = float(r["value"])
        cur: dict = {}
        points: list[tuple[datetime, float]] = []  # (IST time, total main level) once all tanks known
        for t in sorted(by_t):
            cur.update(by_t[t])
            if len(cur) == len(ids):
                points.append((t.astimezone(IST), sum(cur.values())))

        def bi(dt: datetime) -> int:
            return int((dt - start).total_seconds() // 3600)

        carry = 0.0   # unexplained level-rise (<=0) carried forward to net out a later
                      # over-credited inflow whose receipt window lags the actual fill
        for (ta, la), (tb, lb) in zip(points, points[1:]):
            span = (tb - ta).total_seconds()
            if span <= 0:
                continue
            inflow = float(sum(_inflows(db, ta, tb).values()))
            net = (la - lb) + inflow + carry               # consumption over [ta, tb], net of carry
            if net < 0:                                     # level rose beyond credited inflow →
                carry = net                                # keep carrying the deficit, no use this pair
                net = 0.0
            else:
                carry = 0.0
            seg0, seg1 = max(ta, start), min(tb, end)
            if seg1 <= seg0:
                continue
            gap = span > 3600 * 1.5                         # spans >1.5h → averaged across a gap
            cursor = seg0
            while cursor < seg1:
                i = bi(cursor)
                b_end = start + timedelta(hours=i + 1)
                chunk_end = min(b_end, seg1)
                frac = (chunk_end - cursor).total_seconds() / span
                if 0 <= i < hours_back:
                    cons[i] += net * frac
                    inf[i] += inflow * frac
                    if gap:
                        est[i] = True
                cursor = chunk_end
    hours = [
        HourPoint(
            hour=(start + timedelta(hours=i)).isoformat(),
            label=(start + timedelta(hours=i)).strftime("%H:00"),
            consumption_kl=round(max(0.0, cons[i]), 1),
            inflow_kl=round(max(0.0, inf[i]), 1),
            estimated=est[i],
        )
        for i in range(hours_back)
    ]
    return HourlyTrendOut(
        as_of=now.isoformat(),
        hours=hours,
        peak_kl=round(max((h.consumption_kl for h in hours), default=0.0), 1),
        total_kl=round(sum(h.consumption_kl for h in hours), 1),
    )


@report_router.get(
    "/societies/{society_id}/water/hourly-trend",
    response_model=HourlyTrendOut,
    dependencies=[Depends(require_water_view)],
)
def water_hourly_trend(society_id: UUID, hours: int = Query(24, ge=6, le=72)) -> HourlyTrendOut:
    """Rolling hourly main-tank consumption trend for the last `hours` hours (default 24)."""
    with tenant_session(society_id) as db:
        return _hourly_trend(db, hours)


@report_router.post(
    "/societies/{society_id}/water/consumption/close",
    response_model=CloseDayOut,
    dependencies=[Depends(require_close_day)],
)
def close_day(society_id: UUID, date: date_ | None = None) -> CloseDayOut:
    """Close/finalize a water-day (default: yesterday, the last completed day) — compute the
    daily balance from the up-to-06:30 readings, then calibrate & store its weekly and
    monthly rollups. AFM and above only."""
    day = date or _last_completed_day()
    with tenant_session(society_id) as db:
        row = _compute_day(db, society_id, day)
        wk = _recompute_rollup(db, society_id, "week", _week_start(day))
        mo = _recompute_rollup(db, society_id, "month", _month_start(day))
        return CloseDayOut(closed=_row_out(row), week=_rollup_point(wk), month=_rollup_point(mo))


@report_router.get(
    "/societies/{society_id}/water/consumption/morning",
    response_model=MorningRoundOut,
    dependencies=[Depends(require_water_view)],
)
def morning_round(society_id: UUID) -> MorningRoundOut:
    """Today's recorded 06:30 Main-tank levels (the calibrated baseline). The calibrate form
    pre-fills these when recalibrating, so a mistaken save re-writes the SAME values rather
    than clobbering the 6:30 round with the live current reading."""
    open_day = datetime.now(IST).date()
    t0, _t1 = _window(open_day)
    with tenant_session(society_id) as db:
        main = [r for r in _scope_rows(db) if r["service"] in CONSUMPTION_SERVICES]
        ids = [r["id"] for r in main]
        by_loc: dict = {}
        if ids:
            rows = db.execute(
                select(Reading.location_id, Reading.value).where(
                    Reading.metric == "level", Reading.taken_at == t0,
                    Reading.location_id.in_(ids), Reading.superseded_by.is_(None),
                )
            ).all()
            by_loc = {lid: val for lid, val in rows}
        tanks = [
            MorningRoundTank(location_id=r["id"], name=r["name"], service=r["service"],
                             value=by_loc.get(r["id"]))
            for r in main
        ]
        return MorningRoundOut(t0=t0.isoformat(), recorded=bool(by_loc), tanks=tanks)


@report_router.post(
    "/societies/{society_id}/water/consumption/morning",
    response_model=MorningCloseOut,
    dependencies=[Depends(require_close_day)],
)
def morning_close(society_id: UUID, payload: MorningClosePayload) -> MorningCloseOut:
    """The daily 6:30 round over the Main tanks. Record today's 06:30 Main-tank levels, which
    (1) CLOSE yesterday off those levels and (2) OPEN today off the same levels — the shared
    06:30 boundary is both yesterday's closing and today's opening. Stamped at today 06:30 IST.
    Once per day: rejects if today's 06:30 round is already recorded. AFM and above only."""
    # The 6:30 round belongs to the calendar morning it is keyed in (its 06:30 IST boundary),
    # closing the previous day. Using _last_completed_day()+1 was wrong when run BEFORE 06:30:
    # it resolved to YESTERDAY's 06:30 boundary and overwrote the genuine reading already there
    # (e.g. an hourly round), mis-closing the day-before. Anchor to today's calendar date instead.
    open_day = datetime.now(IST).date()  # this morning's 06:30 boundary
    t0, _t1 = _window(open_day)          # open_day 06:30 IST
    yesterday = open_day - timedelta(days=1)
    with tenant_session(society_id) as db:
        main = {r["id"]: r for r in _scope_rows(db) if r["service"] in CONSUMPTION_SERVICES}
        if not payload.readings:
            raise HTTPException(status_code=422, detail="no readings submitted")
        for e in payload.readings:
            if e.location_id not in main:
                raise HTTPException(status_code=422, detail=f"{e.location_id} is not a Main tank")
        # today's 06:30 round already recorded? allow it again as a RECALCULATION — the new
        # round supersedes the old one (readings are append-only), then we recompute.
        existing = db.execute(
            select(Reading).where(
                Reading.metric == "level", Reading.taken_at == t0,
                Reading.location_id.in_(list(main.keys())), Reading.superseded_by.is_(None),
            )
        ).scalars().all()
        existing_by_loc = {r.location_id: r for r in existing}
        recalculated = bool(existing)
        log = ReadingLog(
            society_id=society_id, template_id=None, taken_at=t0, reader=payload.reader,
            status="submitted",
            notes=("Morning 6:30 round — recalculated" if recalculated
                   else "Morning 6:30 round — close yesterday & open today"),
        )
        db.add(log)
        db.flush()
        new_by_loc: dict = {}
        for e in payload.readings:
            r = Reading(
                society_id=society_id, log_id=log.id, location_id=e.location_id,
                metric="level", unit="KL", value=e.value, taken_at=t0, source="manual",
                reader=payload.reader,
            )
            db.add(r)
            new_by_loc[e.location_id] = r
        db.flush()
        for loc, old in existing_by_loc.items():   # supersede the prior round, per tank
            nr = new_by_loc.get(loc)
            if nr is not None:
                old.superseded_by = nr.id
        db.flush()
        n = len(payload.readings)
        row = _compute_day(db, society_id, yesterday)      # close yesterday off these 06:30 levels
        wk = _recompute_rollup(db, society_id, "week", _week_start(yesterday))
        mo = _recompute_rollup(db, society_id, "month", _month_start(yesterday))
        today = _today_live(db)                            # today, now opened off the same levels
        return MorningCloseOut(
            closed=_row_out(row), week=_rollup_point(wk), month=_rollup_point(mo),
            today_live=today, readings_recorded=n, recalculated=recalculated,
        )


@report_router.post(
    "/societies/{society_id}/water/consumption/recompute",
    response_model=list[ConsumptionDayOut],
    dependencies=[Depends(require_close_day)],
)
def recompute_consumption(
    society_id: UUID, date: date_ | None = None, days: int = Query(30, ge=1, le=120)
) -> list[ConsumptionDayOut]:
    """Force a recompute from the readings (and recalibrate rollups). `date` recomputes one
    water-day; otherwise the last `days` completed water-days."""
    with tenant_session(society_id) as db:
        if date is not None:
            r = _compute_day(db, society_id, date)
            _recompute_rollup(db, society_id, "week", _week_start(date))
            _recompute_rollup(db, society_id, "month", _month_start(date))
            return [_row_out(r)]
        rows = _ensure_days(db, society_id, days)
        return [_row_out(r) for r in rows]
