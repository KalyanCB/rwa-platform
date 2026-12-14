"""Catalog seeding + provisioning of common areas, service spaces, amenities,
basements and default assets. All idempotent (only add what's missing)."""
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Asset, AssetType, Cluster, Lease, Location, LocationType, SubCluster
from app.services.spatial import floor_code

# code, label, category, display_order, default_per_floor
LOCATION_TYPES: list[tuple[str, str, str, int, bool]] = [
    ("unit", "Unit", "unit", 0, False),
    ("common_area", "Common Area", "common_area", 1, True),
    ("electrical_shaft", "Electrical Shaft", "service_shaft", 2, False),
    ("fire_shaft", "Fire Shaft", "service_shaft", 3, False),
    ("communication_shaft", "Communication Shaft", "service_shaft", 4, False),
    ("garbage_chute", "Garbage Chute", "service_shaft", 5, False),
    ("lobby", "Lobby", "amenity", 6, False),
    ("lift_lobby", "Lift Lobby", "amenity", 7, False),
    ("csp_room", "CSP Room", "service_shaft", 8, False),
    ("visitor_parking", "Visitor Parking", "parking", 9, False),
    ("laundry_room", "Laundry Room", "leasable", 10, False),
    ("amenity", "Amenity", "amenity", 11, False),  # generic (clubhouse)
    ("building", "Building", "building", 12, False),  # cluster root — holds cluster-level assets (lifts, DGs)
    ("tank", "Tank", "tank", 13, False),  # water tank/sump — pairs with tank_detail
]

ASSET_TYPES: list[tuple[str, str, str, int]] = [
    ("electrical", "Electrical", "immovable", 0),
    ("mechanical", "Mechanical", "immovable", 1),
    ("furniture", "Furniture", "movable", 2),
    ("plumbing", "Plumbing", "immovable", 3),
]

DEFAULT_UNIT_ASSETS: list[tuple[str, str]] = [
    ("Electricity Meter", "electrical"),
    ("Gas Meter", "plumbing"),
]

# Standard service spaces on every floor's common area (incl. basements).
STD_SERVICES = ["electrical_shaft", "fire_shaft", "communication_shaft", "garbage_chute"]
COMMON_AREA_RATIO = Decimal("0.25")


def ensure_location_types(db: Session, society_id) -> dict[str, LocationType]:
    existing = {t.code: t for t in db.execute(select(LocationType).where(LocationType.society_id == society_id)).scalars()}
    for code, label, category, order, dpf in LOCATION_TYPES:
        if code not in existing:
            t = LocationType(society_id=society_id, code=code, label=label, category=category, display_order=order, default_per_floor=dpf)
            db.add(t)
            existing[code] = t
    db.flush()
    return existing


def ensure_asset_types(db: Session, society_id) -> dict[str, AssetType]:
    existing = {t.code: t for t in db.execute(select(AssetType).where(AssetType.society_id == society_id)).scalars()}
    for code, label, mobility, order in ASSET_TYPES:
        if code not in existing:
            t = AssetType(society_id=society_id, code=code, label=label, category="discipline", mobility=mobility, display_order=order)
            db.add(t)
            existing[code] = t
    db.flush()
    return existing


def ensure_cluster_building(db: Session, society_id, cluster: Cluster) -> Location:
    """Get-or-create the cluster's root 'building' location — the anchor for
    cluster-level assets (lifts, DGs, transformers). One per cluster. Idempotent."""
    btype = ensure_location_types(db, society_id)["building"]
    loc = db.scalar(select(Location).where(
        Location.society_id == society_id,
        Location.cluster_id == cluster.id,
        Location.type_id == btype.id,
        Location.sub_cluster_id.is_(None),
        Location.parent_id.is_(None),
    ))
    if loc is None:
        loc = Location(
            society_id=society_id, type_id=btype.id, cluster_id=cluster.id,
            sub_cluster_id=None, parent_id=None,
            code=f"{cluster.code}-BLDG", name=cluster.name,
        )
        db.add(loc)
        db.flush()
    return loc


def ensure_subcluster_building(db: Session, society_id, sub: SubCluster) -> Location:
    """Get-or-create a sub-cluster's (floor's) equipment anchor — holds floor-level assets
    (corridor lights, hose reels, smoke detectors). Created lazily. Idempotent."""
    btype = ensure_location_types(db, society_id)["building"]
    loc = db.scalar(select(Location).where(
        Location.society_id == society_id,
        Location.sub_cluster_id == sub.id,
        Location.type_id == btype.id,
        Location.parent_id.is_(None),
    ))
    if loc is None:
        cluster = db.get(Cluster, sub.cluster_id)
        prefix = f"{cluster.code}-{floor_code(sub.level_index)}" if cluster else sub.code
        loc = Location(
            society_id=society_id, type_id=btype.id, cluster_id=sub.cluster_id,
            sub_cluster_id=sub.id, parent_id=None,
            code=f"{prefix}-EQUIP", name=f"{sub.name} equipment",
        )
        db.add(loc)
        db.flush()
    return loc


def _child(db, society_id, type_obj, common, cluster, sub, suffix, name, order=0) -> Location:
    loc = Location(
        society_id=society_id, type_id=type_obj.id, parent_id=common.id,
        cluster_id=cluster.id, sub_cluster_id=sub.id,
        code=f"{cluster.code}-{floor_code(sub.level_index)}-{suffix}", name=name, display_order=order,
    )
    db.add(loc)
    db.flush()
    return loc


def provision_common_spaces(db: Session, society_id) -> dict[str, int]:
    """Per floor (incl. basements) of every high-rise tower: a Common Area + the
    standard service spaces; Ground += Lobby; B1 += CSP Room + 2 Visitor Parking;
    B2 += a leasable Laundry Room (with a per-tower lessee). Idempotent."""
    ltypes = ensure_location_types(db, society_id)
    atypes = ensure_asset_types(db, society_id)
    unit_type_id = ltypes["unit"].id
    furniture = atypes["furniture"]

    towers = {c.id: c for c in db.execute(
        select(Cluster).where(Cluster.society_id == society_id, Cluster.kind == "high_rise")
    ).scalars()}
    subs = [s for s in db.execute(select(SubCluster).where(SubCluster.society_id == society_id)).scalars() if s.cluster_id in towers]
    have_common = {loc.sub_cluster_id for loc in db.execute(
        select(Location).where(Location.society_id == society_id, Location.type_id == ltypes["common_area"].id)
    ).scalars()}

    n = {"common_areas": 0, "service_spaces": 0, "lobbies": 0, "csp_rooms": 0, "visitor_parkings": 0, "laundry_rooms": 0}
    for sub in subs:
        if sub.id in have_common:
            continue
        cluster = towers[sub.cluster_id]

        if sub.level_index >= 0:
            floor_unit_sqft = db.scalar(select(func.coalesce(func.sum(Location.area_sqft), 0)).where(
                Location.society_id == society_id, Location.type_id == unit_type_id, Location.sub_cluster_id == sub.id
            )) or Decimal(0)
            area = (Decimal(floor_unit_sqft) * COMMON_AREA_RATIO).quantize(Decimal("0.01"))
        else:
            area = None  # basements have no unit basis

        common = Location(
            society_id=society_id, type_id=ltypes["common_area"].id, cluster_id=cluster.id, sub_cluster_id=sub.id,
            code=f"{cluster.code}-{floor_code(sub.level_index)}-CA", name="Common Area", area_sqft=area,
        )
        db.add(common)
        db.flush()
        n["common_areas"] += 1

        for i, sc in enumerate(STD_SERVICES):
            _child(db, society_id, ltypes[sc], common, cluster, sub, sc.split("_")[0].upper()[:4], ltypes[sc].label, i)
            n["service_spaces"] += 1

        if sub.level_index == 0:  # Ground
            lobby = _child(db, society_id, ltypes["lobby"], common, cluster, sub, "LOBBY", "Lobby")
            n["lobbies"] += 1
            db.add(Asset(society_id=society_id, location_id=lobby.id, type_id=furniture.id, name="Sofa Set", quantity=1, mobility="movable", attrs={"config": "3+1+1"}))
            db.add(Asset(society_id=society_id, location_id=lobby.id, type_id=furniture.id, name="Tea Table", quantity=1, mobility="movable"))
        elif sub.level_index == -1:  # Basement 1
            _child(db, society_id, ltypes["csp_room"], common, cluster, sub, "CSP", "CSP Room")
            n["csp_rooms"] += 1
            for p in (1, 2):
                _child(db, society_id, ltypes["visitor_parking"], common, cluster, sub, f"VP{p}", f"Visitor Parking {p}", p)
                n["visitor_parkings"] += 1
        elif sub.level_index == -2:  # Basement 2 — leasable laundry
            laundry = _child(db, society_id, ltypes["laundry_room"], common, cluster, sub, "LAUN", "Laundry Room")
            db.add(Lease(society_id=society_id, location_id=laundry.id, lessee=f"Tower {cluster.code} Laundry Lessee", status="active"))
            n["laundry_rooms"] += 1
    db.flush()
    return n


def provision_default_assets(db: Session, society_id) -> int:
    """Give every unit-location the default named assets (idempotent by name)."""
    atypes = ensure_asset_types(db, society_id)
    unit_type_id = db.scalar(select(LocationType.id).where(LocationType.society_id == society_id, LocationType.code == "unit"))
    unit_ids = [u for (u,) in db.execute(select(Location.id).where(Location.society_id == society_id, Location.type_id == unit_type_id))]
    have = set(db.execute(select(Asset.location_id, Asset.name).where(Asset.society_id == society_id)).all())

    created = 0
    for loc_id in unit_ids:
        for name, type_code in DEFAULT_UNIT_ASSETS:
            if (loc_id, name) not in have:
                at = atypes[type_code]
                db.add(Asset(society_id=society_id, location_id=loc_id, type_id=at.id, name=name, mobility=at.mobility))
                created += 1
    db.flush()
    return created
