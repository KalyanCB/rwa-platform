"""Water topology — tanks. A tank is a location(type=tank) + tank_detail; stock/levels
are NOT here (they come from the readings stream). CRUD + list for the tank onboarding UI,
plus the water dashboard (live stock) and persisted daily consumption balance."""
from datetime import date as date_, datetime, time, timedelta, timezone
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, text

from app.auth.deps import require_console
from app.db.session import tenant_session
from app.models import Asset, Location, LocationType, SubCluster, TankDetail, WaterConsumptionDaily
from app.schemas.water import (
    ConsumptionDayOut,
    ServiceStock,
    StockSummary,
    TankCreate,
    TankDetailOut,
    TankOut,
    TankStockOut,
    TankUpdate,
    WaterDashboardOut,
)

router = APIRouter(dependencies=[Depends(require_console)])

# ── Water balance config ──
IST = ZoneInfo("Asia/Kolkata")
WATER_DAY_BOUNDARY = time(6, 30)          # the daily 06:30 reading round (IST)
SCOPE_SERVICES = ("municipal", "raw", "treated", "fire", "emergency")
MAIN_SERVICES = ("municipal", "raw", "treated")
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
    """Latest non-superseded level (KL) per tank. If `at` is given, the reading must be
    at/before `at` and within FRESH_HOURS of it (a true boundary round, not a stale value)."""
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
        sql += " AND r.taken_at <= :at AND r.taken_at > :tmin"
        params["at"] = at
        params["tmin"] = at - timedelta(hours=FRESH_HOURS)
    sql += " ORDER BY r.location_id, r.taken_at DESC"
    return {r["id"]: {"value": r["value"], "taken_at": r["taken_at"]} for r in db.execute(text(sql), params).mappings()}


def _inflows(db, t0: datetime, t1: datetime) -> dict[str, Decimal]:
    """Water received in (t0, t1] by source, from inlet readings' attrs.volume."""
    rows = db.execute(
        text(
            """
            SELECT lower(r.attrs->>'source_type') AS src,
                   COALESCE(SUM((r.attrs->>'volume')::numeric), 0) AS vol
            FROM readings r
            WHERE r.superseded_by IS NULL AND r.attrs ? 'source_type'
              AND r.taken_at > :t0 AND r.taken_at <= :t1
            GROUP BY 1
            """
        ),
        {"t0": t0, "t1": t1},
    ).mappings().all()
    out = {r["src"]: Decimal(str(r["vol"] or 0)) for r in rows}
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
    return StockSummary(
        as_of=as_of_max.isoformat() if as_of_max else None, services=services,
        main_total_kl=main_cur, main_capacity_kl=main_cap, fire_total_kl=fire_cur,
        fire_capacity_kl=fire_cap, grand_total_kl=grand_cur, grand_capacity_kl=grand_cap,
    )


def _compute_day(db, society_id: UUID, day: date_) -> WaterConsumptionDaily:
    """Compute the water balance for `day` and upsert the persisted row."""
    t0, t1 = _window(day)
    scope = _scope_rows(db)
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

    detail = {
        "scope": list(SCOPE_SERVICES),
        "by_service_opening": _by_service(opening),
        "by_service_closing": _by_service(closing),
        "missing_opening": [names[i] for i in ids if i not in opening],
        "missing_closing": [names[i] for i in ids if i not in closing],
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


@router.get("/societies/{society_id}/water/dashboard", response_model=WaterDashboardOut)
def water_dashboard(society_id: UUID, days: int = Query(14, ge=1, le=90)) -> WaterDashboardOut:
    """Live current stock + the persisted daily consumption for the last `days` completed
    water-days. Completed days that aren't saved yet (or were saved while incomplete) are
    computed and frozen on the way out, so viewing the dashboard keeps the table current."""
    with tenant_session(society_id) as db:
        stock = _stock_summary(db)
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
                r = _compute_day(db, society_id, d)   # save/refresh until the day is complete
            rows.append(r)
        return WaterDashboardOut(stock=stock, consumption=[_row_out(r) for r in rows])


@router.post("/societies/{society_id}/water/consumption/recompute", response_model=list[ConsumptionDayOut])
def recompute_consumption(
    society_id: UUID, date: date_ | None = None, days: int = Query(14, ge=1, le=90)
) -> list[ConsumptionDayOut]:
    """Force a recompute from the readings. `date` recomputes one water-day; otherwise the
    last `days` completed water-days are recomputed and saved."""
    with tenant_session(society_id) as db:
        if date is not None:
            return [_row_out(_compute_day(db, society_id, date))]
        last = _last_completed_day()
        out = [_compute_day(db, society_id, last - timedelta(days=i)) for i in range(days)]
        return [_row_out(r) for r in out]
