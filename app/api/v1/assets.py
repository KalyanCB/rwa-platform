from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select

from app.auth.deps import require_console
from app.db.session import tenant_session
from app.models import Asset, AssetAttribute, AssetType, Cluster, Location, SubCluster
from app.schemas.assets import (
    AssetAttrCreate,
    AssetAttrOut,
    AssetAttrUpdate,
    AssetBrief,
    AssetCreate,
    AssetOut,
    AssetTypeCreate,
    AssetTypeOut,
    AssetUpdate,
)

VALUE_TYPES = {"number", "text", "bool", "enum"}

router = APIRouter(dependencies=[Depends(require_console)])

ALLOWED_STATUS = {"active", "inactive", "removed"}
ALLOWED_SIGNIFICANCE = {"high", "standard"}


def _asset_out(a: Asset, type_map: dict) -> AssetOut:
    t = type_map[a.type_id]
    return AssetOut(
        id=a.id, location_id=a.location_id, type_id=a.type_id,
        type_code=t.code, type_label=t.label,
        name=a.name, identifier=a.identifier, quantity=a.quantity, mobility=a.mobility,
        make=a.make, provider=a.provider, status=a.status, significance=a.significance, installed_on=a.installed_on,
        warranty_until=a.warranty_until, warranty_provider=a.warranty_provider, cost=a.cost, attrs=a.attrs,
    )


def _type_map(db) -> dict:
    return {t.id: t for t in db.execute(select(AssetType)).scalars()}


# ── Asset-type catalog ────────────────────────────────────────────────────────


@router.get("/societies/{society_id}/asset-types", response_model=list[AssetTypeOut])
def list_asset_types(society_id: UUID) -> list[AssetTypeOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(AssetType).order_by(AssetType.display_order, AssetType.label)
        ).scalars().all()
        return [AssetTypeOut.model_validate(r) for r in rows]


@router.post("/societies/{society_id}/asset-types", response_model=AssetTypeOut, status_code=201)
def create_asset_type(society_id: UUID, payload: AssetTypeCreate) -> AssetTypeOut:
    with tenant_session(society_id) as db:
        if db.scalar(select(AssetType).where(AssetType.code == payload.code)) is not None:
            raise HTTPException(status_code=409, detail="asset type code already exists")
        t = AssetType(society_id=society_id, **payload.model_dump())
        db.add(t)
        db.flush()
        return AssetTypeOut.model_validate(t)


# ── Society-wide asset register (for the AMC coverage picker) ─────────────────


@router.get("/societies/{society_id}/assets", response_model=list[AssetBrief])
def list_assets(
    society_id: UUID,
    q: str | None = None,
    cluster_id: UUID | None = None,
    sub_cluster_id: UUID | None = None,
    limit: int = 10000,
) -> list[AssetBrief]:
    """Assets in a scope — society-wide, or every asset in a cluster / sub-cluster (all
    child locations included, since cluster_id/sub_cluster_id are denormalised onto every
    location). Powers the Manage-Assets rollup table and the AMC coverage picker."""
    with tenant_session(society_id) as db:
        type_map = _type_map(db)
        stmt = (
            select(Asset, Location.code, Location.name, Location.parent_id,
                   Location.sub_cluster_id, SubCluster.name, Location.cluster_id, Cluster.name)
            .join(Location, Location.id == Asset.location_id)
            .outerjoin(SubCluster, SubCluster.id == Location.sub_cluster_id)
            .outerjoin(Cluster, Cluster.id == Location.cluster_id)
        )
        if sub_cluster_id is not None:
            stmt = stmt.where(Location.sub_cluster_id == sub_cluster_id)
        elif cluster_id is not None:
            stmt = stmt.where(Location.cluster_id == cluster_id)
        if q:
            like = f"%{q.strip()}%"
            stmt = stmt.where(or_(Asset.name.ilike(like), Asset.identifier.ilike(like), Asset.make.ilike(like)))
        stmt = stmt.order_by(Asset.name).limit(min(limit, 10000))
        rows = db.execute(stmt).all()
        return [
            AssetBrief(
                id=a.id, name=a.name, identifier=a.identifier, make=a.make,
                type_code=type_map[a.type_id].code, type_label=type_map[a.type_id].label,
                status=a.status, significance=a.significance, location_id=a.location_id, location_code=loc_code, location_name=loc_name,
                location_parent_id=parent_id, sub_cluster_id=sc_id, sub_cluster_name=sc_name,
                cluster_id=cl_id, cluster_name=cl_name,
            )
            for a, loc_code, loc_name, parent_id, sc_id, sc_name, cl_id, cl_name in rows
        ]


# ── Assets on any location ────────────────────────────────────────────────────


@router.get("/societies/{society_id}/locations/{location_id}/assets", response_model=list[AssetOut])
def list_location_assets(society_id: UUID, location_id: UUID) -> list[AssetOut]:
    with tenant_session(society_id) as db:
        type_map = _type_map(db)
        rows = db.execute(
            select(Asset).where(Asset.location_id == location_id).order_by(Asset.created_at)
        ).scalars().all()
        return [_asset_out(a, type_map) for a in rows]


@router.post(
    "/societies/{society_id}/locations/{location_id}/assets", response_model=AssetOut, status_code=201
)
def add_location_asset(society_id: UUID, location_id: UUID, payload: AssetCreate) -> AssetOut:
    if payload.status not in ALLOWED_STATUS:
        raise HTTPException(status_code=422, detail=f"status must be one of {sorted(ALLOWED_STATUS)}")
    if payload.significance not in ALLOWED_SIGNIFICANCE:
        raise HTTPException(status_code=422, detail=f"significance must be one of {sorted(ALLOWED_SIGNIFICANCE)}")
    with tenant_session(society_id) as db:
        if db.get(Location, location_id) is None:
            raise HTTPException(status_code=404, detail="location not found")
        at = db.get(AssetType, payload.type_id)
        if at is None:
            raise HTTPException(status_code=422, detail="unknown asset type")
        data = payload.model_dump()
        data["attrs"] = data.get("attrs") or {}
        asset = Asset(society_id=society_id, location_id=location_id, mobility=at.mobility, **data)
        db.add(asset)
        db.flush()
        return _asset_out(asset, _type_map(db))


@router.patch(
    "/societies/{society_id}/locations/{location_id}/assets/{asset_id}", response_model=AssetOut
)
def update_location_asset(
    society_id: UUID, location_id: UUID, asset_id: UUID, payload: AssetUpdate
) -> AssetOut:
    data = payload.model_dump(exclude_unset=True)
    if data.get("status") is not None and data["status"] not in ALLOWED_STATUS:
        raise HTTPException(status_code=422, detail=f"status must be one of {sorted(ALLOWED_STATUS)}")
    with tenant_session(society_id) as db:
        asset = db.get(Asset, asset_id)
        if asset is None or asset.location_id != location_id:
            raise HTTPException(status_code=404, detail="asset not found")
        if data.get("type_id") is not None and db.get(AssetType, data["type_id"]) is None:
            raise HTTPException(status_code=422, detail="unknown asset type")
        for key, value in data.items():
            setattr(asset, key, value)
        db.flush()
        return _asset_out(asset, _type_map(db))


@router.delete(
    "/societies/{society_id}/locations/{location_id}/assets/{asset_id}", status_code=204
)
def delete_location_asset(society_id: UUID, location_id: UUID, asset_id: UUID) -> None:
    with tenant_session(society_id) as db:
        asset = db.get(Asset, asset_id)
        if asset is None or asset.location_id != location_id:
            raise HTTPException(status_code=404, detail="asset not found")
        db.delete(asset)


# ── Extended attributes (configurable typed fields on an asset) ────────────────


def _attr_out(a: AssetAttribute) -> AssetAttrOut:
    return AssetAttrOut(
        id=a.id, label=a.label, value_type=a.value_type, unit=a.unit,
        options=a.options or [], value=a.value, display_order=a.display_order,
    )


@router.get("/societies/{society_id}/assets/{asset_id}/attributes", response_model=list[AssetAttrOut])
def list_asset_attributes(society_id: UUID, asset_id: UUID) -> list[AssetAttrOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(AssetAttribute).where(AssetAttribute.asset_id == asset_id)
            .order_by(AssetAttribute.display_order, AssetAttribute.label)
        ).scalars().all()
        return [_attr_out(a) for a in rows]


@router.post("/societies/{society_id}/assets/{asset_id}/attributes", response_model=AssetAttrOut, status_code=201)
def add_asset_attribute(society_id: UUID, asset_id: UUID, payload: AssetAttrCreate) -> AssetAttrOut:
    if payload.value_type not in VALUE_TYPES:
        raise HTTPException(status_code=422, detail=f"value_type must be one of {sorted(VALUE_TYPES)}")
    with tenant_session(society_id) as db:
        if db.get(Asset, asset_id) is None:
            raise HTTPException(status_code=404, detail="asset not found")
        n = db.scalar(select(func.count()).select_from(AssetAttribute).where(AssetAttribute.asset_id == asset_id)) or 0
        data = payload.model_dump()
        data["display_order"] = data.get("display_order") or n
        a = AssetAttribute(society_id=society_id, asset_id=asset_id, **data)
        db.add(a)
        db.flush()
        return _attr_out(a)


@router.patch("/societies/{society_id}/assets/{asset_id}/attributes/{attr_id}", response_model=AssetAttrOut)
def update_asset_attribute(society_id: UUID, asset_id: UUID, attr_id: UUID, payload: AssetAttrUpdate) -> AssetAttrOut:
    data = payload.model_dump(exclude_unset=True)
    if data.get("value_type") is not None and data["value_type"] not in VALUE_TYPES:
        raise HTTPException(status_code=422, detail=f"value_type must be one of {sorted(VALUE_TYPES)}")
    with tenant_session(society_id) as db:
        a = db.get(AssetAttribute, attr_id)
        if a is None or a.asset_id != asset_id:
            raise HTTPException(status_code=404, detail="attribute not found")
        for k, v in data.items():
            setattr(a, k, v)
        db.flush()
        return _attr_out(a)


@router.delete("/societies/{society_id}/assets/{asset_id}/attributes/{attr_id}", status_code=204)
def delete_asset_attribute(society_id: UUID, asset_id: UUID, attr_id: UUID) -> None:
    with tenant_session(society_id) as db:
        a = db.get(AssetAttribute, attr_id)
        if a is None or a.asset_id != asset_id:
            raise HTTPException(status_code=404, detail="attribute not found")
        db.delete(a)
