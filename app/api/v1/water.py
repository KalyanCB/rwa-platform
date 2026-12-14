"""Water topology — tanks. A tank is a location(type=tank) + tank_detail; stock/levels
are NOT here (they come from the readings stream). CRUD + list for the tank onboarding UI."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from app.auth.deps import require_console
from app.db.session import tenant_session
from app.models import Asset, Location, LocationType, SubCluster, TankDetail
from app.schemas.water import TankCreate, TankDetailOut, TankOut, TankUpdate

router = APIRouter(dependencies=[Depends(require_console)])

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
