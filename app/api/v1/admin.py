from collections import defaultdict
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select

from app.auth.deps import require_console, require_platform_admin
from app.db.session import admin_session, tenant_session
from app.models import Asset, Cluster, Lease, Location, LocationType, Society, SubCluster, UnitDetail
from app.schemas.admin import SocietyRegisterRequest, SocietyRegisterResponse, SocietyResponse
from app.schemas.spatial import (
    AmenityBrief,
    AmenityCreate,
    ClusterCreate,
    ClusterSummary,
    ClusterUpdate,
    CommonAreaOut,
    FloorUnits,
    LeaseUpsert,
    LocationChild,
    LocationDetail,
    LocationOption,
    LocationTypeOut,
    LocationUpdate,
    UnitAttrs,
    SpaceCreate,
    SpaceOut,
    SubClusterCreate,
    SubClusterOut,
    SubClusterUpdate,
    UnitBrief,
    UnitUpdate,
)
from app.services.provisioning import ensure_cluster_building, ensure_subcluster_building
from app.services.registration import register_society

LEASABLE_CATEGORIES = {"amenity", "leasable"}


def _lessee_map(db, location_ids) -> dict:
    ids = list(location_ids)
    if not ids:
        return {}
    rows = db.execute(select(Lease.location_id, Lease.lessee).where(Lease.location_id.in_(ids))).all()
    return {lid: lessee for lid, lessee in rows}


def _asset_counts(db, location_ids) -> dict:
    ids = list(location_ids)
    if not ids:
        return {}
    return dict(
        db.execute(
            select(Asset.location_id, func.count()).where(Asset.location_id.in_(ids)).group_by(Asset.location_id)
        ).all()
    )


router = APIRouter(dependencies=[Depends(require_console)])

ALLOWED_CATEGORY = {"living", "amenity", "commercial", "service", "common_space"}
ALLOWED_OCCUPANCY = {"owner", "tenant", "vacant", "na"}


def _unit_type_id(db) -> UUID:
    tid = db.scalar(select(LocationType.id).where(LocationType.code == "unit"))
    if tid is None:
        raise HTTPException(status_code=409, detail="society has no 'unit' location type (not seeded)")
    return tid


def _unit_brief(loc: Location, detail: UnitDetail) -> UnitBrief:
    return UnitBrief(
        id=loc.id,
        code=loc.code,
        position_index=loc.position_index,
        facing=detail.facing,
        area_sqft=float(loc.area_sqft) if loc.area_sqft is not None else None,
        category=detail.category,
        unit_type=detail.unit_type,
        name=detail.name,
        occupancy=detail.occupancy,
    )


@router.post("/societies", response_model=SocietyRegisterResponse, status_code=status.HTTP_201_CREATED)
def create_society(req: SocietyRegisterRequest) -> SocietyRegisterResponse:
    with admin_session() as db:
        society, membership = register_society(db, req)
        return SocietyRegisterResponse(
            society=SocietyResponse.model_validate(society),
            admin_membership_id=membership.id,
        )


@router.get("/societies", response_model=list[SocietyResponse])
def list_societies() -> list[SocietyResponse]:
    with admin_session() as db:
        rows = db.execute(select(Society).order_by(Society.created_at.desc())).scalars().all()
        return [SocietyResponse.model_validate(r) for r in rows]


@router.get("/societies/{society_id}", response_model=SocietyResponse)
def get_society(society_id: UUID) -> SocietyResponse:
    with admin_session() as db:
        society = db.get(Society, society_id)
        if society is None:
            raise HTTPException(status_code=404, detail="society not found")
        return SocietyResponse.model_validate(society)


# ── Drill-down (unit-locations) ───────────────────────────────────────────────


@router.get("/societies/{society_id}/clusters", response_model=list[ClusterSummary])
def society_clusters(society_id: UUID) -> list[ClusterSummary]:
    with tenant_session(society_id) as db:
        unit_type = _unit_type_id(db)
        clusters = db.execute(select(Cluster).order_by(Cluster.display_order)).scalars().all()
        count_rows = db.execute(
            select(
                Location.cluster_id,
                func.count().label("total"),
                func.count().filter(UnitDetail.category == "living").label("living"),
            )
            .join(UnitDetail, UnitDetail.location_id == Location.id)
            .where(Location.type_id == unit_type)
            .group_by(Location.cluster_id)
        ).all()
        counts = {cid: (total, living) for cid, total, living in count_rows}
        # standalone amenity locations (clubhouse) per cluster
        amenity_rows = db.execute(
            select(Location.cluster_id, func.count())
            .join(LocationType, LocationType.id == Location.type_id)
            .where(Location.parent_id.is_(None), LocationType.category == "amenity")
            .group_by(Location.cluster_id)
        ).all()
        amenity_counts = {cid: n for cid, n in amenity_rows}
        result = []
        for c in clusters:
            total, living = counts.get(c.id, (0, 0))
            result.append(ClusterSummary(
                id=c.id, code=c.code, name=c.name, kind=c.kind,
                level_min=c.level_min, level_max=c.level_max,
                unit_count=total, living_count=living, amenity_count=total - living,
                amenity_space_count=amenity_counts.get(c.id, 0),
            ))
        return result


@router.get("/societies/{society_id}/clusters/{cluster_id}/floors", response_model=list[FloorUnits])
def cluster_floors(society_id: UUID, cluster_id: UUID) -> list[FloorUnits]:
    with tenant_session(society_id) as db:
        unit_type = _unit_type_id(db)
        subs = db.execute(
            select(SubCluster).where(SubCluster.cluster_id == cluster_id).order_by(SubCluster.level_index)
        ).scalars().all()
        rows = db.execute(
            select(Location, UnitDetail)
            .join(UnitDetail, UnitDetail.location_id == Location.id)
            .where(Location.cluster_id == cluster_id, Location.type_id == unit_type)
            .order_by(Location.position_index)
        ).all()
        by_sub: dict[UUID, list[UnitBrief]] = defaultdict(list)
        for loc, detail in rows:
            by_sub[loc.sub_cluster_id].append(_unit_brief(loc, detail))

        # standalone amenities (e.g. clubhouse) = direct floor children of category 'amenity'
        amenity_locs = db.execute(
            select(Location)
            .join(LocationType, LocationType.id == Location.type_id)
            .where(
                Location.cluster_id == cluster_id,
                Location.parent_id.is_(None),
                LocationType.category == "amenity",
            )
            .order_by(Location.position_index)
        ).scalars().all()
        a_counts = _asset_counts(db, [a.id for a in amenity_locs])
        a_lessees = _lessee_map(db, [a.id for a in amenity_locs])
        by_sub_amenity: dict[UUID, list[AmenityBrief]] = defaultdict(list)
        for a in amenity_locs:
            by_sub_amenity[a.sub_cluster_id].append(AmenityBrief(
                id=a.id, code=a.code, name=a.name,
                area_sqft=float(a.area_sqft) if a.area_sqft is not None else None,
                asset_count=a_counts.get(a.id, 0), leasable=True, lessee=a_lessees.get(a.id),
            ))
        return [
            FloorUnits(sub_cluster_id=s.id, level_index=s.level_index, code=s.code, name=s.name,
                       units=by_sub.get(s.id, []), amenities=by_sub_amenity.get(s.id, []))
            for s in subs
        ]


@router.get("/societies/{society_id}/clusters/{cluster_id}/building")
def cluster_building(society_id: UUID, cluster_id: UUID) -> dict:
    """The cluster's root 'building' location — anchor for cluster-level assets (lifts,
    DGs). Created on first access so any cluster can hold building assets."""
    with tenant_session(society_id) as db:
        cluster = db.get(Cluster, cluster_id)
        if cluster is None:
            raise HTTPException(status_code=404, detail="cluster not found")
        bldg = ensure_cluster_building(db, society_id, cluster)
        count = _asset_counts(db, [bldg.id]).get(bldg.id, 0)
        return {"id": str(bldg.id), "code": bldg.code, "name": bldg.name, "asset_count": count}


@router.patch("/societies/{society_id}/units/{location_id}", response_model=UnitBrief)
def update_unit(society_id: UUID, location_id: UUID, payload: UnitUpdate) -> UnitBrief:
    data = payload.model_dump(exclude_unset=True)
    if data.get("category") is not None and data["category"] not in ALLOWED_CATEGORY:
        raise HTTPException(status_code=422, detail=f"category must be one of {sorted(ALLOWED_CATEGORY)}")
    if data.get("occupancy") is not None and data["occupancy"] not in ALLOWED_OCCUPANCY:
        raise HTTPException(status_code=422, detail=f"occupancy must be one of {sorted(ALLOWED_OCCUPANCY)}")
    with tenant_session(society_id) as db:
        loc = db.get(Location, location_id)
        detail = db.scalar(select(UnitDetail).where(UnitDetail.location_id == location_id))
        if loc is None or detail is None:
            raise HTTPException(status_code=404, detail="unit not found")
        if "area_sqft" in data:
            loc.area_sqft = data["area_sqft"]
        for key in ("facing", "unit_type", "category", "name", "occupancy"):
            if key in data:
                setattr(detail, key, data[key])
        db.flush()
        return _unit_brief(loc, detail)


# ── Common areas / service shafts / amenities ─────────────────────────────────


@router.get("/societies/{society_id}/location-types", response_model=list[LocationTypeOut])
def list_location_types(society_id: UUID) -> list[LocationTypeOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(select(LocationType).order_by(LocationType.display_order)).scalars().all()
        return [
            LocationTypeOut(id=t.id, code=t.code, label=t.label, category=t.category, display_order=t.display_order)
            for t in rows
        ]


def _space_out(db, loc: Location, type_map: dict, lessee: str | None = None) -> SpaceOut:
    t = type_map[loc.type_id]
    n = db.scalar(select(func.count()).select_from(Asset).where(Asset.location_id == loc.id)) or 0
    return SpaceOut(
        id=loc.id, type_code=t.code, type_label=t.label, category=t.category,
        name=loc.name, area_sqft=float(loc.area_sqft) if loc.area_sqft is not None else None,
        asset_count=n, leasable=t.category in LEASABLE_CATEGORIES, lessee=lessee,
    )


@router.get("/societies/{society_id}/floors/{sub_cluster_id}/common", response_model=CommonAreaOut)
def floor_common(society_id: UUID, sub_cluster_id: UUID) -> CommonAreaOut:
    with tenant_session(society_id) as db:
        type_map = {t.id: t for t in db.execute(select(LocationType)).scalars()}
        ca_type = next((t.id for t in type_map.values() if t.code == "common_area"), None)
        unit_type = _unit_type_id(db)
        common = db.scalar(
            select(Location).where(Location.sub_cluster_id == sub_cluster_id, Location.type_id == ca_type)
        )
        if common is None:
            raise HTTPException(status_code=404, detail="no common area for this floor")
        floor_unit_sqft = float(db.scalar(
            select(func.coalesce(func.sum(Location.area_sqft), 0)).where(
                Location.sub_cluster_id == sub_cluster_id, Location.type_id == unit_type
            )
        ) or 0)
        area = float(common.area_sqft) if common.area_sqft is not None else None
        pct = (area / floor_unit_sqft * 100) if area is not None and floor_unit_sqft else None
        children = db.execute(
            select(Location).where(Location.parent_id == common.id).order_by(Location.display_order)
        ).scalars().all()
        lessees = _lessee_map(db, [c.id for c in children])
        return CommonAreaOut(
            id=common.id, name=common.name, area_sqft=area,
            floor_unit_sqft=floor_unit_sqft, pct_of_floor=pct,
            children=[_space_out(db, c, type_map, lessees.get(c.id)) for c in children],
        )


@router.get("/societies/{society_id}/sub-clusters/{sub_cluster_id}/building")
def sub_cluster_building(society_id: UUID, sub_cluster_id: UUID) -> dict:
    """The sub-cluster's (floor's) equipment anchor — holds floor-level assets. Lazily created."""
    with tenant_session(society_id) as db:
        sub = db.get(SubCluster, sub_cluster_id)
        if sub is None:
            raise HTTPException(status_code=404, detail="sub-cluster not found")
        bldg = ensure_subcluster_building(db, society_id, sub)
        count = _asset_counts(db, [bldg.id]).get(bldg.id, 0)
        return {"id": str(bldg.id), "code": bldg.code, "name": bldg.name, "asset_count": count}


@router.get(
    "/societies/{society_id}/sub-clusters/{sub_cluster_id}/locations",
    response_model=list[LocationOption],
)
def sub_cluster_locations(society_id: UUID, sub_cluster_id: UUID) -> list[LocationOption]:
    """Every location under a sub-cluster (anchor + amenities/spaces/units) — the pick-list
    of destinations when moving an asset. Anchor first, then named spaces, then units."""
    with tenant_session(society_id) as db:
        sub = db.get(SubCluster, sub_cluster_id)
        if sub is None:
            raise HTTPException(status_code=404, detail="sub-cluster not found")
        ensure_subcluster_building(db, society_id, sub)  # make sure the anchor exists
        type_map = {t.id: t for t in db.execute(select(LocationType)).scalars()}
        locs = list(
            db.execute(
                select(Location)
                .where(Location.sub_cluster_id == sub_cluster_id)
                .order_by(Location.display_order, Location.name)
            ).scalars()
        )
        counts = _asset_counts(db, [loc.id for loc in locs])
        rank = {"building": 0, "common_area": 1, "unit": 3}
        locs.sort(key=lambda loc: (rank.get(type_map[loc.type_id].code, 2), loc.name or ""))
        return [
            LocationOption(
                id=loc.id, code=loc.code, name=loc.name,
                type_label=type_map[loc.type_id].label, asset_count=counts.get(loc.id, 0),
            )
            for loc in locs
        ]


@router.get("/societies/{society_id}/locations/{location_id}", response_model=LocationDetail)
def location_detail(society_id: UUID, location_id: UUID) -> LocationDetail:
    """One location with its attributes, children and asset count. Powers the recursive
    Unit/Space detail page: a unit returns `unit` attrs, a space returns its `children`."""
    with tenant_session(society_id) as db:
        loc = db.get(Location, location_id)
        if loc is None:
            raise HTTPException(status_code=404, detail="location not found")
        type_map = {t.id: t for t in db.execute(select(LocationType)).scalars()}
        lt = type_map[loc.type_id]
        detail = db.scalar(select(UnitDetail).where(UnitDetail.location_id == location_id))
        unit = UnitAttrs(
            facing=detail.facing, unit_type=detail.unit_type,
            category=detail.category, occupancy=detail.occupancy,
        ) if detail is not None else None

        kids = db.execute(
            select(Location).where(Location.parent_id == location_id).order_by(Location.display_order)
        ).scalars().all()
        kid_counts = _asset_counts(db, [k.id for k in kids])
        kid_lessees = _lessee_map(db, [k.id for k in kids])
        children = [
            LocationChild(
                id=k.id, type_code=type_map[k.type_id].code, type_label=type_map[k.type_id].label,
                category=type_map[k.type_id].category, name=k.name,
                area_sqft=float(k.area_sqft) if k.area_sqft is not None else None,
                asset_count=kid_counts.get(k.id, 0),
                leasable=type_map[k.type_id].category in LEASABLE_CATEGORIES,
                lessee=kid_lessees.get(k.id),
            )
            for k in kids
        ]
        return LocationDetail(
            id=loc.id, type_code=lt.code, type_label=lt.label,
            category=detail.category if detail is not None else lt.category,
            code=loc.code, name=loc.name,
            area_sqft=float(loc.area_sqft) if loc.area_sqft is not None else None,
            status=loc.status,
            leasable=lt.category in LEASABLE_CATEGORIES,
            lessee=_lessee_map(db, [loc.id]).get(loc.id),
            unit=unit, children=children,
            asset_count=_asset_counts(db, [loc.id]).get(loc.id, 0),
        )


@router.patch("/societies/{society_id}/locations/{location_id}", response_model=SpaceOut)
def update_location(society_id: UUID, location_id: UUID, payload: LocationUpdate) -> SpaceOut:
    data = payload.model_dump(exclude_unset=True)
    with tenant_session(society_id) as db:
        loc = db.get(Location, location_id)
        if loc is None:
            raise HTTPException(status_code=404, detail="location not found")
        for key, value in data.items():
            setattr(loc, key, value)
        db.flush()
        type_map = {t.id: t for t in db.execute(select(LocationType)).scalars()}
        lessee = _lessee_map(db, [loc.id]).get(loc.id)
        return _space_out(db, loc, type_map, lessee)


@router.post("/societies/{society_id}/floors/{sub_cluster_id}/spaces", response_model=SpaceOut, status_code=201)
def add_space(society_id: UUID, sub_cluster_id: UUID, payload: SpaceCreate) -> SpaceOut:
    with tenant_session(society_id) as db:
        sub = db.get(SubCluster, sub_cluster_id)
        if sub is None:
            raise HTTPException(status_code=404, detail="floor not found")
        if db.get(LocationType, payload.type_id) is None:
            raise HTTPException(status_code=422, detail="unknown location type")
        common = db.scalar(
            select(Location)
            .join(LocationType, LocationType.id == Location.type_id)
            .where(Location.sub_cluster_id == sub_cluster_id, LocationType.code == "common_area")
        )
        loc = Location(
            society_id=society_id, type_id=payload.type_id, parent_id=common.id if common else None,
            cluster_id=sub.cluster_id, sub_cluster_id=sub_cluster_id, name=payload.name,
        )
        db.add(loc)
        db.flush()
        type_map = {t.id: t for t in db.execute(select(LocationType)).scalars()}
        return _space_out(db, loc, type_map)


@router.delete("/societies/{society_id}/locations/{location_id}", status_code=204)
def delete_location(society_id: UUID, location_id: UUID) -> None:
    with tenant_session(society_id) as db:
        loc = db.get(Location, location_id)
        if loc is None:
            raise HTTPException(status_code=404, detail="location not found")
        db.delete(loc)


# ── Structure editing (add/remove clusters, sub-clusters, amenities) ──────────


@router.post("/societies/{society_id}/clusters", dependencies=[Depends(require_platform_admin)], response_model=ClusterSummary, status_code=201)
def create_cluster(society_id: UUID, payload: ClusterCreate) -> ClusterSummary:
    with tenant_session(society_id) as db:
        if db.scalar(select(Cluster).where(Cluster.code == payload.code)) is not None:
            raise HTTPException(status_code=409, detail="cluster code already exists")
        order = (db.scalar(select(func.max(Cluster.display_order))) or 0) + 1
        c = Cluster(society_id=society_id, display_order=order, **payload.model_dump())
        db.add(c)
        db.flush()
        return ClusterSummary(
            id=c.id, code=c.code, name=c.name, kind=c.kind, level_min=c.level_min, level_max=c.level_max,
            unit_count=0, living_count=0, amenity_count=0, amenity_space_count=0,
        )


def _cluster_summary(db, c: Cluster) -> ClusterSummary:
    unit_type = _unit_type_id(db)
    total = db.scalar(
        select(func.count()).select_from(Location)
        .join(UnitDetail, UnitDetail.location_id == Location.id)
        .where(Location.cluster_id == c.id, Location.type_id == unit_type)
    ) or 0
    living = db.scalar(
        select(func.count()).select_from(Location)
        .join(UnitDetail, UnitDetail.location_id == Location.id)
        .where(Location.cluster_id == c.id, Location.type_id == unit_type, UnitDetail.category == "living")
    ) or 0
    amenity_spaces = db.scalar(
        select(func.count()).select_from(Location)
        .join(LocationType, LocationType.id == Location.type_id)
        .where(Location.cluster_id == c.id, Location.parent_id.is_(None), LocationType.category == "amenity")
    ) or 0
    return ClusterSummary(
        id=c.id, code=c.code, name=c.name, kind=c.kind, level_min=c.level_min, level_max=c.level_max,
        unit_count=total, living_count=living, amenity_count=total - living, amenity_space_count=amenity_spaces,
    )


@router.patch("/societies/{society_id}/clusters/{cluster_id}", dependencies=[Depends(require_platform_admin)], response_model=ClusterSummary)
def update_cluster(society_id: UUID, cluster_id: UUID, payload: ClusterUpdate) -> ClusterSummary:
    with tenant_session(society_id) as db:
        c = db.get(Cluster, cluster_id)
        if c is None:
            raise HTTPException(status_code=404, detail="cluster not found")
        data = payload.model_dump(exclude_unset=True)
        new_code = data.get("code")
        if new_code and new_code != c.code:
            if db.scalar(select(Cluster).where(Cluster.code == new_code)) is not None:
                raise HTTPException(status_code=409, detail="cluster code already exists")
        for k, v in data.items():
            setattr(c, k, v)
        db.flush()
        return _cluster_summary(db, c)


@router.delete("/societies/{society_id}/clusters/{cluster_id}", dependencies=[Depends(require_platform_admin)], status_code=204)
def delete_cluster(society_id: UUID, cluster_id: UUID) -> None:
    with tenant_session(society_id) as db:
        c = db.get(Cluster, cluster_id)
        if c is None:
            raise HTTPException(status_code=404, detail="cluster not found")
        db.delete(c)


@router.post("/societies/{society_id}/clusters/{cluster_id}/sub-clusters", dependencies=[Depends(require_platform_admin)], response_model=SubClusterOut, status_code=201)
def add_sub_cluster(society_id: UUID, cluster_id: UUID, payload: SubClusterCreate) -> SubClusterOut:
    with tenant_session(society_id) as db:
        cluster = db.get(Cluster, cluster_id)
        if cluster is None:
            raise HTTPException(status_code=404, detail="cluster not found")
        s = SubCluster(
            society_id=society_id, cluster_id=cluster_id, code=payload.code, name=payload.name,
            level_index=payload.level_index, kind=payload.kind, display_order=payload.level_index,
        )
        db.add(s)
        db.flush()
        return SubClusterOut(id=s.id, cluster_id=cluster_id, code=s.code, name=s.name, level_index=s.level_index, kind=s.kind)


@router.patch("/societies/{society_id}/sub-clusters/{sub_cluster_id}", dependencies=[Depends(require_platform_admin)], response_model=SubClusterOut)
def update_sub_cluster(society_id: UUID, sub_cluster_id: UUID, payload: SubClusterUpdate) -> SubClusterOut:
    with tenant_session(society_id) as db:
        s = db.get(SubCluster, sub_cluster_id)
        if s is None:
            raise HTTPException(status_code=404, detail="sub-cluster not found")
        data = payload.model_dump(exclude_unset=True)
        new_code = data.get("code")
        if new_code and new_code != s.code:
            dup = db.scalar(
                select(SubCluster).where(
                    SubCluster.cluster_id == s.cluster_id, SubCluster.code == new_code
                )
            )
            if dup is not None:
                raise HTTPException(status_code=409, detail="floor code already exists in this cluster")
        for k, v in data.items():
            setattr(s, k, v)
        if "level_index" in data:
            s.display_order = data["level_index"]
        db.flush()
        return SubClusterOut(id=s.id, cluster_id=s.cluster_id, code=s.code, name=s.name, level_index=s.level_index, kind=s.kind)


@router.delete("/societies/{society_id}/sub-clusters/{sub_cluster_id}", dependencies=[Depends(require_platform_admin)], status_code=204)
def delete_sub_cluster(society_id: UUID, sub_cluster_id: UUID) -> None:
    with tenant_session(society_id) as db:
        s = db.get(SubCluster, sub_cluster_id)
        if s is None:
            raise HTTPException(status_code=404, detail="sub-cluster not found")
        db.delete(s)


@router.post("/societies/{society_id}/sub-clusters/{sub_cluster_id}/amenities", response_model=AmenityBrief, status_code=201)
def add_amenity(society_id: UUID, sub_cluster_id: UUID, payload: AmenityCreate) -> AmenityBrief:
    with tenant_session(society_id) as db:
        sub = db.get(SubCluster, sub_cluster_id)
        if sub is None:
            raise HTTPException(status_code=404, detail="sub-cluster not found")
        ltype = db.scalar(select(LocationType).where(LocationType.code == payload.type_code))
        if ltype is None:
            raise HTTPException(status_code=422, detail="unknown location type")
        cluster = db.get(Cluster, sub.cluster_id)
        n = db.scalar(select(func.count()).select_from(Location).where(Location.sub_cluster_id == sub_cluster_id)) or 0
        loc = Location(
            society_id=society_id, type_id=ltype.id, cluster_id=sub.cluster_id, sub_cluster_id=sub_cluster_id,
            code=f"{cluster.code}-{sub.code}-A{n + 1}", name=payload.name, position_index=n, display_order=n,
        )
        db.add(loc)
        db.flush()
        return AmenityBrief(id=loc.id, code=loc.code, name=loc.name, area_sqft=None, asset_count=0, leasable=True, lessee=None)


@router.put("/societies/{society_id}/locations/{location_id}/lease")
def upsert_lease(society_id: UUID, location_id: UUID, payload: LeaseUpsert) -> dict:
    """Set/clear the lessee of a leasable location. Empty lessee clears the lease."""
    with tenant_session(society_id) as db:
        if db.get(Location, location_id) is None:
            raise HTTPException(status_code=404, detail="location not found")
        lease = db.scalar(select(Lease).where(Lease.location_id == location_id))
        lessee = (payload.lessee or "").strip() or None
        if lessee is None:
            if lease is not None:
                db.delete(lease)
            return {"lessee": None, "status": None}
        if lease is None:
            lease = Lease(society_id=society_id, location_id=location_id, lessee=lessee, status=payload.status)
            db.add(lease)
        else:
            lease.lessee = lessee
            lease.status = payload.status
        db.flush()
        return {"lessee": lease.lessee, "status": lease.status}
