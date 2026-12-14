"""Spatial generator — materializes sub-clusters and unit-LOCATIONS (+ unit_detail)
from a cluster's floor template, honouring per-(level, position) overrides."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Cluster, FloorTemplateUnit, Location, SubCluster, UnitDetail, UnitOverride


def floor_code(level_index: int) -> str:
    if level_index == 0:
        return "G"
    if level_index < 0:
        return f"B{-level_index}"
    return str(level_index)


def floor_name(level_index: int) -> str:
    if level_index == 0:
        return "Ground"
    if level_index < 0:
        return f"Basement {-level_index}"
    return f"Floor {level_index}"


def unit_code(cluster_code: str, level_index: int, position_index: int) -> str:
    # ‹Tower›‹Floor(2)›‹Unit(2)›; Ground uses a "G" prefix → AG01, A0101, A1201.
    if level_index == 0:
        return f"{cluster_code}G{position_index:02d}"
    return f"{cluster_code}{level_index:02d}{position_index:02d}"


def generate_cluster(db: Session, cluster: Cluster, unit_type_id) -> int:
    """Create sub-clusters for basements (no units) + floors, and a location(type=unit)
    with unit_detail for each template slot on floor levels. Returns unit count."""
    template_units = (
        db.execute(
            select(FloorTemplateUnit)
            .where(FloorTemplateUnit.template_id == cluster.template_id)
            .order_by(FloorTemplateUnit.position_index)
        )
        .scalars()
        .all()
        if cluster.template_id is not None
        else []
    )
    overrides = db.execute(
        select(UnitOverride).where(UnitOverride.cluster_id == cluster.id)
    ).scalars().all()
    override_map = {(o.level_index, o.position_index): o for o in overrides}

    basement_levels = [-i for i in range(1, cluster.basement_count + 1)]  # -1, -2, …
    floor_levels = list(range(cluster.level_min, cluster.level_max + 1))

    created = 0
    for level in basement_levels + floor_levels:
        sub = SubCluster(
            society_id=cluster.society_id,
            cluster_id=cluster.id,
            code=floor_code(level),
            name=floor_name(level),
            kind="basement" if level < 0 else "floor",
            level_index=level,
            display_order=level,
        )
        db.add(sub)
        db.flush()

        if level < 0:
            continue  # basements hold no residential units

        for tu in template_units:
            ov = override_map.get((level, tu.position_index))
            if ov is not None and ov.action == "absent":
                continue
            category = tu.category
            name = None
            if ov is not None and ov.action == "repurpose":
                category = ov.category or tu.category
                name = ov.name

            loc = Location(
                society_id=cluster.society_id,
                type_id=unit_type_id,
                cluster_id=cluster.id,
                sub_cluster_id=sub.id,
                code=unit_code(cluster.code, level, tu.position_index),
                name=name,
                area_sqft=tu.area_sqft,
                position_index=tu.position_index,
                display_order=tu.position_index,
            )
            db.add(loc)
            db.flush()
            db.add(
                UnitDetail(
                    society_id=cluster.society_id,
                    location_id=loc.id,
                    facing=tu.facing,
                    category=category,
                    name=name,
                    occupancy="vacant" if category == "living" else "na",
                )
            )
            created += 1
    db.flush()
    return created
