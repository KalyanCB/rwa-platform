"""AMC contracts, coverage (grouping), per-asset PPM schedules and the append-only
service-event log, plus the stitched asset-detail read. Derived values (next-due) are
computed at read time from the event log — never stored."""
from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from app.auth.deps import require_console
from app.db.session import tenant_session
from app.models import AmcContract, AmcCoverage, Asset, AssetType, Location, ServiceEvent, ServiceSchedule
from app.schemas.assets import AssetMove, AssetOut, AssetUpdate
from app.schemas.maintenance import (
    AssetDetail,
    ContractBrief,
    ContractCreate,
    ContractDetail,
    ContractOut,
    ContractUpdate,
    CoverageAdd,
    CoveredAssetOut,
    ScheduleCreate,
    ScheduleOut,
    ScheduleUpdate,
    ServiceEventCreate,
    ServiceEventOut,
)

router = APIRouter(dependencies=[Depends(require_console)])

COVERAGE_VALUES = {"comprehensive", "non_comprehensive", "parts_only", "labour_only"}
CONTRACT_STATUS = {"active", "expired", "terminated"}
FREQ_VALUES = {"monthly", "quarterly", "half_yearly", "annual", "custom"}
FREQ_DAYS = {"monthly": 30, "quarterly": 91, "half_yearly": 182, "annual": 365}
SOURCE_VALUES = {"contract", "inhouse"}
EVENT_TYPES = {"ppm", "breakdown", "inspection", "install", "replacement"}
PERFORMED_BY = {"vendor", "inhouse"}
SEVERITY_VALUES = {"normal", "safety", "entrapment"}
ASSET_STATUS = {"active", "inactive", "removed"}


def _require(value, allowed, field):
    if value is not None and value not in allowed:
        raise HTTPException(status_code=422, detail=f"{field} must be one of {sorted(allowed)}")


# ── serialisers ───────────────────────────────────────────────────────────────
def _contract_out(db, c: AmcContract) -> ContractOut:
    n = db.scalar(select(func.count()).select_from(AmcCoverage).where(AmcCoverage.contract_id == c.id)) or 0
    return ContractOut(
        id=c.id, vendor=c.vendor, reference=c.reference, coverage=c.coverage,
        ppm_frequency=c.ppm_frequency, start_on=c.start_on, end_on=c.end_on,
        cost=c.cost, cost_period=c.cost_period, status=c.status, notes=c.notes, asset_count=n,
    )


def _asset_out(a: Asset, type_map: dict) -> AssetOut:
    t = type_map[a.type_id]
    return AssetOut(
        id=a.id, location_id=a.location_id, type_id=a.type_id, type_code=t.code, type_label=t.label,
        name=a.name, identifier=a.identifier, quantity=a.quantity, mobility=a.mobility,
        make=a.make, provider=a.provider, status=a.status, significance=a.significance, installed_on=a.installed_on,
        warranty_until=a.warranty_until, warranty_provider=a.warranty_provider, cost=a.cost, attrs=a.attrs,
    )


def _event_out(e: ServiceEvent) -> ServiceEventOut:
    return ServiceEventOut(
        id=e.id, asset_id=e.asset_id, contract_id=e.contract_id, event_type=e.event_type,
        performed_by=e.performed_by, vendor=e.vendor, technician=e.technician,
        reported_at=e.reported_at, responded_at=e.responded_at, restored_at=e.restored_at,
        downtime_min=e.downtime_min, severity=e.severity, notes=e.notes,
        superseded_by=e.superseded_by, created_at=e.created_at,
    )


def _last_ppm_date(db, asset_id: UUID, performed_by: str) -> date | None:
    """Latest completed PPM (of a given performer) for the asset — the schedule's basis."""
    e = db.scalar(
        select(ServiceEvent)
        .where(
            ServiceEvent.asset_id == asset_id,
            ServiceEvent.event_type == "ppm",
            ServiceEvent.performed_by == performed_by,
            ServiceEvent.superseded_by.is_(None),
        )
        .order_by(func.coalesce(
            ServiceEvent.restored_at, ServiceEvent.responded_at, ServiceEvent.reported_at, ServiceEvent.created_at
        ).desc())
        .limit(1)
    )
    if e is None:
        return None
    stamp = e.restored_at or e.responded_at or e.reported_at or e.created_at
    return stamp.date() if stamp is not None else None


def _schedule_out(db, sch: ServiceSchedule) -> ScheduleOut:
    performer = "vendor" if sch.source == "contract" else "inhouse"
    last = _last_ppm_date(db, sch.asset_id, performer)
    days = sch.interval_days if sch.frequency == "custom" else FREQ_DAYS.get(sch.frequency)
    next_due = last + timedelta(days=days) if (last is not None and days) else None
    return ScheduleOut(
        id=sch.id, asset_id=sch.asset_id, source=sch.source, contract_id=sch.contract_id,
        frequency=sch.frequency, interval_days=sch.interval_days, active=sch.active,
        last_serviced_on=last, next_due_on=next_due,
    )


# ── AMC contracts (society-wide) ──────────────────────────────────────────────
@router.get("/societies/{society_id}/amc-contracts", response_model=list[ContractOut])
def list_contracts(society_id: UUID) -> list[ContractOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(select(AmcContract).order_by(AmcContract.created_at.desc())).scalars().all()
        return [_contract_out(db, c) for c in rows]


@router.post("/societies/{society_id}/amc-contracts", response_model=ContractOut, status_code=201)
def create_contract(society_id: UUID, payload: ContractCreate) -> ContractOut:
    _require(payload.coverage, COVERAGE_VALUES, "coverage")
    _require(payload.status, CONTRACT_STATUS, "status")
    if payload.ppm_frequency:
        _require(payload.ppm_frequency, FREQ_VALUES - {"custom"}, "ppm_frequency")
    with tenant_session(society_id) as db:
        c = AmcContract(society_id=society_id, **payload.model_dump())
        db.add(c)
        db.flush()
        return _contract_out(db, c)


def _covered_assets(db, contract_id: UUID) -> list[CoveredAssetOut]:
    rows = db.execute(
        select(Asset).join(AmcCoverage, AmcCoverage.asset_id == Asset.id)
        .where(AmcCoverage.contract_id == contract_id).order_by(Asset.name)
    ).scalars().all()
    return [CoveredAssetOut(id=a.id, name=a.name, identifier=a.identifier, make=a.make,
                            status=a.status, location_id=a.location_id) for a in rows]


@router.get("/societies/{society_id}/amc-contracts/{contract_id}", response_model=ContractDetail)
def get_contract(society_id: UUID, contract_id: UUID) -> ContractDetail:
    with tenant_session(society_id) as db:
        c = db.get(AmcContract, contract_id)
        if c is None:
            raise HTTPException(status_code=404, detail="contract not found")
        base = _contract_out(db, c)
        return ContractDetail(**base.model_dump(), assets=_covered_assets(db, contract_id))


@router.patch("/societies/{society_id}/amc-contracts/{contract_id}", response_model=ContractOut)
def update_contract(society_id: UUID, contract_id: UUID, payload: ContractUpdate) -> ContractOut:
    data = payload.model_dump(exclude_unset=True)
    _require(data.get("coverage"), COVERAGE_VALUES, "coverage")
    _require(data.get("status"), CONTRACT_STATUS, "status")
    if data.get("ppm_frequency"):
        _require(data["ppm_frequency"], FREQ_VALUES - {"custom"}, "ppm_frequency")
    with tenant_session(society_id) as db:
        c = db.get(AmcContract, contract_id)
        if c is None:
            raise HTTPException(status_code=404, detail="contract not found")
        for k, v in data.items():
            setattr(c, k, v)
        db.flush()
        return _contract_out(db, c)


@router.delete("/societies/{society_id}/amc-contracts/{contract_id}", status_code=204)
def delete_contract(society_id: UUID, contract_id: UUID) -> None:
    with tenant_session(society_id) as db:
        c = db.get(AmcContract, contract_id)
        if c is None:
            raise HTTPException(status_code=404, detail="contract not found")
        db.delete(c)


@router.post("/societies/{society_id}/amc-contracts/{contract_id}/assets", response_model=ContractDetail)
def add_coverage(society_id: UUID, contract_id: UUID, payload: CoverageAdd) -> ContractDetail:
    """Cover one or many assets under this contract (the grouping). Skips already-covered."""
    with tenant_session(society_id) as db:
        c = db.get(AmcContract, contract_id)
        if c is None:
            raise HTTPException(status_code=404, detail="contract not found")
        existing = {
            aid for (aid,) in db.execute(
                select(AmcCoverage.asset_id).where(AmcCoverage.contract_id == contract_id)
            )
        }
        for aid in payload.asset_ids:
            if aid in existing:
                continue
            if db.get(Asset, aid) is None:
                raise HTTPException(status_code=422, detail=f"asset {aid} not found")
            db.add(AmcCoverage(society_id=society_id, contract_id=contract_id, asset_id=aid))
        db.flush()
        base = _contract_out(db, c)
        return ContractDetail(**base.model_dump(), assets=_covered_assets(db, contract_id))


@router.delete("/societies/{society_id}/amc-contracts/{contract_id}/assets/{asset_id}", status_code=204)
def remove_coverage(society_id: UUID, contract_id: UUID, asset_id: UUID) -> None:
    with tenant_session(society_id) as db:
        cov = db.scalar(select(AmcCoverage).where(
            AmcCoverage.contract_id == contract_id, AmcCoverage.asset_id == asset_id
        ))
        if cov is None:
            raise HTTPException(status_code=404, detail="coverage not found")
        db.delete(cov)


# ── Asset detail + rich update ────────────────────────────────────────────────
@router.get("/societies/{society_id}/assets/{asset_id}", response_model=AssetDetail)
def asset_detail(society_id: UUID, asset_id: UUID) -> AssetDetail:
    with tenant_session(society_id) as db:
        a = db.get(Asset, asset_id)
        if a is None:
            raise HTTPException(status_code=404, detail="asset not found")
        type_map = {t.id: t for t in db.execute(select(AssetType)).scalars()}
        contracts = db.execute(
            select(AmcContract).join(AmcCoverage, AmcCoverage.contract_id == AmcContract.id)
            .where(AmcCoverage.asset_id == asset_id).order_by(AmcContract.end_on.desc().nullslast())
        ).scalars().all()
        schedules = db.execute(
            select(ServiceSchedule).where(ServiceSchedule.asset_id == asset_id).order_by(ServiceSchedule.source)
        ).scalars().all()
        events = db.execute(
            select(ServiceEvent).where(ServiceEvent.asset_id == asset_id)
            .order_by(ServiceEvent.created_at.desc()).limit(20)
        ).scalars().all()
        base = _asset_out(a, type_map)
        return AssetDetail(
            **base.model_dump(),
            contracts=[ContractBrief(id=c.id, vendor=c.vendor, reference=c.reference,
                                     coverage=c.coverage, status=c.status, end_on=c.end_on) for c in contracts],
            schedules=[_schedule_out(db, s) for s in schedules],
            recent_events=[_event_out(e) for e in events],
        )


@router.patch("/societies/{society_id}/assets/{asset_id}", response_model=AssetOut)
def update_asset(society_id: UUID, asset_id: UUID, payload: AssetUpdate) -> AssetOut:
    data = payload.model_dump(exclude_unset=True)
    _require(data.get("status"), ASSET_STATUS, "status")
    with tenant_session(society_id) as db:
        a = db.get(Asset, asset_id)
        if a is None:
            raise HTTPException(status_code=404, detail="asset not found")
        if data.get("type_id") is not None and db.get(AssetType, data["type_id"]) is None:
            raise HTTPException(status_code=422, detail="unknown asset type")
        for k, v in data.items():
            setattr(a, k, v)
        db.flush()
        return _asset_out(a, {t.id: t for t in db.execute(select(AssetType)).scalars()})


@router.patch("/societies/{society_id}/assets/{asset_id}/move", response_model=AssetOut)
def move_asset(society_id: UUID, asset_id: UUID, payload: AssetMove) -> AssetOut:
    """Relocate an asset to a different location. The rollup (cluster / sub-cluster) follows
    automatically since it is derived from the location."""
    with tenant_session(society_id) as db:
        a = db.get(Asset, asset_id)
        if a is None:
            raise HTTPException(status_code=404, detail="asset not found")
        dest = db.get(Location, payload.location_id)
        if dest is None:
            raise HTTPException(status_code=422, detail="destination location not found")
        a.location_id = dest.id
        db.flush()
        return _asset_out(a, {t.id: t for t in db.execute(select(AssetType)).scalars()})


# ── Service schedules (per asset) ─────────────────────────────────────────────
@router.post("/societies/{society_id}/assets/{asset_id}/schedules", response_model=ScheduleOut, status_code=201)
def add_schedule(society_id: UUID, asset_id: UUID, payload: ScheduleCreate) -> ScheduleOut:
    _require(payload.source, SOURCE_VALUES, "source")
    _require(payload.frequency, FREQ_VALUES, "frequency")
    with tenant_session(society_id) as db:
        if db.get(Asset, asset_id) is None:
            raise HTTPException(status_code=404, detail="asset not found")
        sch = ServiceSchedule(society_id=society_id, asset_id=asset_id, **payload.model_dump())
        db.add(sch)
        db.flush()
        return _schedule_out(db, sch)


@router.patch("/societies/{society_id}/assets/{asset_id}/schedules/{schedule_id}", response_model=ScheduleOut)
def update_schedule(society_id: UUID, asset_id: UUID, schedule_id: UUID, payload: ScheduleUpdate) -> ScheduleOut:
    data = payload.model_dump(exclude_unset=True)
    _require(data.get("source"), SOURCE_VALUES, "source")
    _require(data.get("frequency"), FREQ_VALUES, "frequency")
    with tenant_session(society_id) as db:
        sch = db.get(ServiceSchedule, schedule_id)
        if sch is None or sch.asset_id != asset_id:
            raise HTTPException(status_code=404, detail="schedule not found")
        for k, v in data.items():
            setattr(sch, k, v)
        db.flush()
        return _schedule_out(db, sch)


@router.delete("/societies/{society_id}/assets/{asset_id}/schedules/{schedule_id}", status_code=204)
def delete_schedule(society_id: UUID, asset_id: UUID, schedule_id: UUID) -> None:
    with tenant_session(society_id) as db:
        sch = db.get(ServiceSchedule, schedule_id)
        if sch is None or sch.asset_id != asset_id:
            raise HTTPException(status_code=404, detail="schedule not found")
        db.delete(sch)


# ── Service events (append-only) ──────────────────────────────────────────────
@router.get("/societies/{society_id}/assets/{asset_id}/service-events", response_model=list[ServiceEventOut])
def list_service_events(society_id: UUID, asset_id: UUID) -> list[ServiceEventOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(ServiceEvent).where(ServiceEvent.asset_id == asset_id)
            .order_by(ServiceEvent.created_at.desc())
        ).scalars().all()
        return [_event_out(e) for e in rows]


@router.post("/societies/{society_id}/assets/{asset_id}/service-events", response_model=ServiceEventOut, status_code=201)
def add_service_event(society_id: UUID, asset_id: UUID, payload: ServiceEventCreate) -> ServiceEventOut:
    _require(payload.event_type, EVENT_TYPES, "event_type")
    _require(payload.performed_by, PERFORMED_BY, "performed_by")
    _require(payload.severity, SEVERITY_VALUES, "severity")
    with tenant_session(society_id) as db:
        if db.get(Asset, asset_id) is None:
            raise HTTPException(status_code=404, detail="asset not found")
        data = payload.model_dump()
        supersedes = data.pop("supersedes")
        e = ServiceEvent(society_id=society_id, asset_id=asset_id, **data)
        db.add(e)
        db.flush()
        if supersedes is not None:
            old = db.get(ServiceEvent, supersedes)
            if old is None or old.asset_id != asset_id:
                raise HTTPException(status_code=422, detail="superseded event not found")
            old.superseded_by = e.id
            db.flush()
        return _event_out(e)
