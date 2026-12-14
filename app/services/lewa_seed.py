"""Lansum Etania (LEWA) full spatial seed — Direction B (locations model).

Towers A-G, Ground + 1-19. Generates unit-locations from shared floor templates
(A=B, C=G, D=F; E unique) with overrides (D/F drop U2 on G & 1; E repurposes U5/U6
on G = Creche/Supermarket and 1 = Library/Yoga), then provisions common areas,
service shafts, ground-floor lobbies, and default unit meters.
"""
from sqlalchemy import delete
from sqlalchemy.orm import Session

from sqlalchemy import select

from app.models import Asset, AssetType, Cluster, FloorTemplate, FloorTemplateUnit, Lease, Location, UnitOverride
from app.services.clubhouse import provision_clubhouse
from app.services.podium import provision_podium
from app.services.provisioning import (
    ensure_asset_types,
    ensure_cluster_building,
    ensure_location_types,
    provision_common_spaces,
    provision_default_assets,
)
from app.services.spatial import generate_cluster

TEMPLATES: dict[str, list[tuple[int, str, str, int]]] = {
    "AB": [(1, "U1", "E", 4085), (2, "U2", "W", 4085)],
    "CG": [(1, "U1", "E", 3485), (2, "U2", "E", 3485), (3, "U3", "W", 3485), (4, "U4", "W", 3485)],
    "DF": [
        (1, "U1", "N", 2400), (2, "U2", "N", 1890), (3, "U3", "W", 2185),
        (4, "U4", "W", 2185), (5, "U5", "E", 2345),
    ],
    "E": [
        (1, "U1", "W", 2200), (2, "U2", "N", 2220), (3, "U3", "N", 2220),
        (4, "U4", "E", 2210), (5, "U5", "W", 2450), (6, "U6", "E", 2540),
    ],
}

CLUSTERS: list[tuple[str, str]] = [
    ("A", "AB"), ("B", "AB"), ("C", "CG"), ("D", "DF"),
    ("E", "E"), ("F", "DF"), ("G", "CG"),
]

# LEWA lift register (28 total) — each lift is a distinct asset (28 statutory licenses,
# per-lift AMC scorecard/uptime/MTBF). cluster_code → (passenger #, make, service #, make).
# Towers A,B: 2 passenger; C–G: 3 passenger; all 1 service; Clubhouse: 1 + 1 (all Johnson).
LEWA_LIFTS: dict[str, tuple[int, str, int, str]] = {
    "A": (2, "Toshiba HS", 1, "Johnson"),
    "B": (2, "Toshiba HS", 1, "Johnson"),
    "C": (3, "Toshiba HS", 1, "Johnson"),
    "D": (3, "Toshiba HS", 1, "Johnson"),
    "E": (3, "Toshiba HS", 1, "Johnson"),
    "F": (3, "Toshiba HS", 1, "Johnson"),
    "G": (3, "Toshiba HS", 1, "Johnson"),
    "CH": (1, "Johnson", 1, "Johnson"),
}


def provision_lewa_lifts(db: Session, society_id) -> int:
    """Prepopulate each tower/clubhouse building with its lifts (idempotent by name).
    Mechanical discipline; make = manufacturer, provider = AMC vendor (two-vendor)."""
    mech = ensure_asset_types(db, society_id)["mechanical"]
    created = 0
    for code, (pcount, pmake, scount, smake) in LEWA_LIFTS.items():
        cluster = db.scalar(select(Cluster).where(Cluster.society_id == society_id, Cluster.code == code))
        if cluster is None:
            continue
        bldg = ensure_cluster_building(db, society_id, cluster)
        have = {a.name for a in db.execute(
            select(Asset).where(Asset.society_id == society_id, Asset.location_id == bldg.id)
        ).scalars()}
        plan = [(f"Passenger Lift {i}", pmake, "passenger", f"{code}-P{i}") for i in range(1, pcount + 1)]
        plan += [(f"Service Lift {i}", smake, "service", f"{code}-S{i}") for i in range(1, scount + 1)]
        for name, make, cls, ident in plan:
            if name in have:
                continue
            db.add(Asset(
                society_id=society_id, location_id=bldg.id, type_id=mech.id, name=name,
                make=make, provider=make, identifier=ident, mobility="immovable", status="active",
                attrs={"asset_class": "lift", "lift_class": cls},
            ))
            created += 1
    db.flush()
    return created


OVERRIDES: dict[str, list[tuple[int, int, str, str | None, str | None]]] = {
    "D": [(0, 2, "absent", None, None), (1, 2, "absent", None, None)],
    "F": [(0, 2, "absent", None, None), (1, 2, "absent", None, None)],
    "E": [
        (0, 5, "repurpose", "amenity", "Creche"),
        (0, 6, "repurpose", "commercial", "Supermarket"),
        (1, 5, "repurpose", "amenity", "Library"),
        (1, 6, "repurpose", "amenity", "Yoga Room"),
    ],
}


def seed_lewa_spatial(db: Session, society_id) -> dict:
    """Idempotent full rebuild of LEWA's spatial model + assets."""
    # Clear (locations cascade unit_detail + assets + child locations).
    db.execute(delete(Location).where(Location.society_id == society_id))
    db.flush()
    db.execute(delete(AssetType).where(AssetType.society_id == society_id))  # now unreferenced
    db.execute(delete(Cluster).where(Cluster.society_id == society_id))
    db.execute(delete(FloorTemplate).where(FloorTemplate.society_id == society_id))
    db.flush()

    ltypes = ensure_location_types(db, society_id)
    ensure_asset_types(db, society_id)
    unit_type_id = ltypes["unit"].id

    template_ids: dict[str, object] = {}
    for key, slots in TEMPLATES.items():
        tpl = FloorTemplate(society_id=society_id, name=f"LEWA {key} typical floor")
        db.add(tpl)
        db.flush()
        template_ids[key] = tpl.id
        for pos, label, facing, area in slots:
            db.add(FloorTemplateUnit(
                society_id=society_id, template_id=tpl.id, position_index=pos,
                label=label, facing=facing, area_sqft=area,
            ))
    db.flush()

    units = 0
    for order, (code, tkey) in enumerate(CLUSTERS):
        cluster = Cluster(
            society_id=society_id, code=code, name=f"Tower {code}", kind="high_rise",
            level_min=0, level_max=19, basement_count=2,
            template_id=template_ids[tkey], display_order=order,
        )
        db.add(cluster)
        db.flush()
        for level, pos, action, category, name in OVERRIDES.get(code, []):
            db.add(UnitOverride(
                society_id=society_id, cluster_id=cluster.id, level_index=level,
                position_index=pos, action=action, category=category, name=name,
            ))
        db.flush()
        units += generate_cluster(db, cluster, unit_type_id)

    spaces = provision_common_spaces(db, society_id)
    assets = provision_default_assets(db, society_id)
    clubhouse = provision_clubhouse(db, society_id)
    podium = provision_podium(db, society_id)
    lifts = provision_lewa_lifts(db, society_id)

    # Lease the Supermarket (Tower E, EG06) — the leasable-space exemplar.
    supermarket = db.execute(
        select(Location).where(Location.society_id == society_id, Location.code == "EG06")
    ).scalar_one_or_none()
    if supermarket is not None and db.scalar(
        select(Lease.id).where(Lease.location_id == supermarket.id)
    ) is None:
        db.add(Lease(society_id=society_id, location_id=supermarket.id, lessee="Supermarket Lessee", status="active"))
        db.flush()

    return {"clusters": len(CLUSTERS) + 2, "units": units, **spaces, "unit_assets": assets, **clubhouse, **podium, "lifts": lifts}
