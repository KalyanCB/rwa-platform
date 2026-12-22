"""Garden & Landscaping API — location structure + plant-inventory registry.

Locations are seeded from the spatial model (towers' podiums + the shared Podium cluster).
This router lets the Garden Supervisor / FM / MC feed the plant-inventory registry (the design /
expected plan) per location, gradually. Monthly counts, the daily garden checklist and the MMR
aggregation build on top and arrive later.
"""
from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm.attributes import flag_modified

from app.auth.deps import Principal, require_garden_manage, require_garden_view
from app.db.session import tenant_session
from app.models.garden import GardenLocation, GardenPlant
from app.models.spatial import Cluster, SubCluster
from app.schemas.garden import (
    GardenLocationOut,
    GardenObservation,
    GardenObservationCreate,
    GardenPlantCreate,
    GardenPlantOut,
    GardenPlantUpdate,
)

router = APIRouter()


def _f(x) -> float:
    return float(x or 0)


def _plant_out(p: GardenPlant) -> GardenPlantOut:
    return GardenPlantOut(
        id=p.id, location_id=p.location_id, layer=p.layer, category=p.category,
        common_name=p.common_name, botanical_name=p.botanical_name, planter_box=p.planter_box,
        design_qty=_f(p.design_qty),
        length_m=_f(p.length_m) if p.length_m is not None else None,
        photo_key=p.photo_key, display_order=p.display_order, active=p.active,
    )


def _get_plant(db, plant_id: UUID) -> GardenPlant:
    p = db.get(GardenPlant, plant_id)
    if p is None:
        raise HTTPException(status_code=404, detail="plant line not found")
    return p


@router.get("/societies/{society_id}/garden-locations", response_model=list[GardenLocationOut],
            dependencies=[Depends(require_garden_view)])
def list_locations(society_id: UUID, cluster_id: UUID | None = None,
                   active: bool | None = None) -> list[GardenLocationOut]:
    with tenant_session(society_id) as db:
        q = select(GardenLocation)
        if cluster_id:
            q = q.where(GardenLocation.cluster_id == cluster_id)
        if active is not None:
            q = q.where(GardenLocation.active.is_(active))
        locs = db.execute(q.order_by(GardenLocation.display_order, GardenLocation.code)).scalars().all()

        clusters = {c.id: c for c in db.execute(select(Cluster)).scalars().all()}
        subs = {s.id: s for s in db.execute(select(SubCluster)).scalars().all()}

        # plant counts + design totals per location (active lines only)
        agg = db.execute(
            select(GardenPlant.location_id, func.count(), func.coalesce(func.sum(GardenPlant.design_qty), 0))
            .where(GardenPlant.active.is_(True))
            .group_by(GardenPlant.location_id)
        ).all()
        counts = {r[0]: (int(r[1]), _f(r[2])) for r in agg}

        out: list[GardenLocationOut] = []
        for loc in locs:
            cl = clusters.get(loc.cluster_id)
            sc = subs.get(loc.sub_cluster_id) if loc.sub_cluster_id else None
            n, total = counts.get(loc.id, (0, 0.0))
            out.append(GardenLocationOut(
                id=loc.id, cluster_id=loc.cluster_id,
                cluster_code=cl.code if cl else None, cluster_name=cl.name if cl else None,
                sub_cluster_id=loc.sub_cluster_id, sub_cluster_name=sc.name if sc else None,
                code=loc.code, name=loc.name, area_type=loc.area_type,
                approx_area_sqm=_f(loc.approx_area_sqm) if loc.approx_area_sqm is not None else None,
                planter_boxes=loc.planter_boxes, display_order=loc.display_order, active=loc.active,
                plant_count=n, design_total=total,
                observations=(loc.attrs or {}).get("observations", []),
            ))
        return out


@router.get("/societies/{society_id}/garden-locations/{loc_id}/plants",
            response_model=list[GardenPlantOut], dependencies=[Depends(require_garden_view)])
def list_plants(society_id: UUID, loc_id: UUID) -> list[GardenPlantOut]:
    with tenant_session(society_id) as db:
        rows = db.execute(
            select(GardenPlant).where(GardenPlant.location_id == loc_id)
            .order_by(GardenPlant.active.desc(), GardenPlant.display_order, GardenPlant.common_name)
        ).scalars().all()
        return [_plant_out(p) for p in rows]


@router.post("/societies/{society_id}/garden-locations/{loc_id}/plants",
             response_model=GardenPlantOut, status_code=201,
             dependencies=[Depends(require_garden_manage)])
def create_plant(society_id: UUID, loc_id: UUID, payload: GardenPlantCreate) -> GardenPlantOut:
    if not payload.common_name.strip():
        raise HTTPException(status_code=422, detail="plant name is required")
    with tenant_session(society_id) as db:
        loc = db.get(GardenLocation, loc_id)
        if loc is None:
            raise HTTPException(status_code=404, detail="location not found")
        maxord = db.execute(
            select(func.coalesce(func.max(GardenPlant.display_order), -1))
            .where(GardenPlant.location_id == loc_id)
        ).scalar() or -1
        p = GardenPlant(
            society_id=society_id, location_id=loc_id,
            layer=payload.layer, category=payload.category,
            common_name=payload.common_name.strip(),
            botanical_name=(payload.botanical_name or "").strip() or None,
            planter_box=(payload.planter_box or "").strip() or None,
            design_qty=payload.design_qty or 0,
            length_m=payload.length_m, photo_key=(payload.photo_key or "").strip() or None,
            display_order=int(maxord) + 1,
        )
        db.add(p); db.flush()
        return _plant_out(p)


@router.patch("/societies/{society_id}/garden-plants/{plant_id}",
              response_model=GardenPlantOut, dependencies=[Depends(require_garden_manage)])
def edit_plant(society_id: UUID, plant_id: UUID, payload: GardenPlantUpdate) -> GardenPlantOut:
    with tenant_session(society_id) as db:
        p = _get_plant(db, plant_id)
        if payload.layer is not None:
            p.layer = payload.layer
        if payload.category is not None:
            p.category = payload.category
        if payload.common_name is not None:
            if not payload.common_name.strip():
                raise HTTPException(status_code=422, detail="plant name cannot be blank")
            p.common_name = payload.common_name.strip()
        if payload.botanical_name is not None:
            p.botanical_name = payload.botanical_name.strip() or None
        if payload.planter_box is not None:
            p.planter_box = payload.planter_box.strip() or None
        if payload.design_qty is not None:
            p.design_qty = payload.design_qty
        if payload.length_m is not None:
            p.length_m = payload.length_m
        if payload.photo_key is not None:
            p.photo_key = payload.photo_key.strip() or None
        if payload.active is not None:
            p.active = payload.active
        db.flush()
        return _plant_out(p)


@router.delete("/societies/{society_id}/garden-plants/{plant_id}", status_code=204,
               dependencies=[Depends(require_garden_manage)])
def delete_plant(society_id: UUID, plant_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get_plant(db, plant_id))


def _actor_label(principal: Principal) -> str:
    if principal.kind == "platform_admin":
        return "Admin"
    return principal.role or (principal.tier.title() if principal.tier else "Staff")


def _get_location(db, loc_id: UUID) -> GardenLocation:
    loc = db.get(GardenLocation, loc_id)
    if loc is None:
        raise HTTPException(status_code=404, detail="Garden location not found")
    return loc


@router.get("/societies/{society_id}/garden-locations/{loc_id}/observations",
            response_model=list[GardenObservation], dependencies=[Depends(require_garden_view)])
def list_observations(society_id: UUID, loc_id: UUID) -> list[GardenObservation]:
    with tenant_session(society_id) as db:
        return (_get_location(db, loc_id).attrs or {}).get("observations", [])


@router.post("/societies/{society_id}/garden-locations/{loc_id}/observations",
             response_model=list[GardenObservation], status_code=201)
def add_observation(society_id: UUID, loc_id: UUID, payload: GardenObservationCreate,
                    principal: Principal = Depends(require_garden_manage)) -> list[GardenObservation]:
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Observation text is required")
    with tenant_session(society_id) as db:
        loc = _get_location(db, loc_id)
        attrs = dict(loc.attrs or {})
        obs = list(attrs.get("observations", []))
        obs.append({
            "id": uuid4().hex,
            "text": text,
            "by": _actor_label(principal),
            "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        })
        attrs["observations"] = obs
        loc.attrs = attrs
        flag_modified(loc, "attrs")
        return obs


@router.delete("/societies/{society_id}/garden-locations/{loc_id}/observations/{obs_id}",
               response_model=list[GardenObservation], dependencies=[Depends(require_garden_manage)])
def delete_observation(society_id: UUID, loc_id: UUID, obs_id: str) -> list[GardenObservation]:
    with tenant_session(society_id) as db:
        loc = _get_location(db, loc_id)
        attrs = dict(loc.attrs or {})
        obs = [o for o in attrs.get("observations", []) if o.get("id") != obs_id]
        attrs["observations"] = obs
        loc.attrs = attrs
        flag_modified(loc, "attrs")
        return obs
