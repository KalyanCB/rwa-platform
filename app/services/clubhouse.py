"""Clubhouse cluster provisioning — amenities per floor (from discovery §7.7),
with leases for the leased-revenue amenities."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Cluster, Lease, Location, SubCluster
from app.services.provisioning import ensure_location_types
from app.services.spatial import floor_code, generate_cluster

# level_index -> [amenity name]
CLUBHOUSE_AMENITIES: dict[int, list[str]] = {
    -2: ["Badminton Court 1", "Badminton Court 2"],
    -1: ["CRM Room"],
    0: ["Restaurant", "Banquet Hall", "Lobby Lounge"],
    1: ["Banquet Hall"],
    2: ["Clinic", "Multi-purpose Hall", "Outdoor Lounge"],
    3: ["Gym"],
    4: ["Indoor Games"],
    5: ["Salon", "Theater"],
    6: ["Co-working", "Guest Rooms", "MC Room"],
    7: ["Swimming Pool"],
}
LEASED_AMENITIES = {"Restaurant", "Clinic", "Salon", "Co-working"}


def provision_clubhouse(db: Session, society_id) -> dict[str, int]:
    """Create the Clubhouse cluster (if missing), its floors, and its amenities."""
    ltypes = ensure_location_types(db, society_id)
    amenity_type = ltypes["amenity"]

    cluster = db.execute(
        select(Cluster).where(Cluster.society_id == society_id, Cluster.code == "CH")
    ).scalar_one_or_none()
    if cluster is None:
        cluster = Cluster(
            society_id=society_id, code="CH", name="Clubhouse", kind="clubhouse",
            level_min=0, level_max=7, basement_count=2, template_id=None, display_order=99,
        )
        db.add(cluster)
        db.flush()
        # generate_cluster makes the floor/basement sub-clusters (no units, no template)
        generate_cluster(db, cluster, unit_type_id=None)

    subs = {s.level_index: s for s in db.execute(
        select(SubCluster).where(SubCluster.cluster_id == cluster.id)
    ).scalars()}

    n_amenity = n_lease = 0
    for level, names in CLUBHOUSE_AMENITIES.items():
        sub = subs.get(level)
        if sub is None:
            continue
        for i, name in enumerate(names):
            loc = Location(
                society_id=society_id, type_id=amenity_type.id, cluster_id=cluster.id,
                sub_cluster_id=sub.id, code=f"CH-{floor_code(level)}-{i + 1:02d}",
                name=name, position_index=i, display_order=i,
            )
            db.add(loc)
            db.flush()
            n_amenity += 1
            if name in LEASED_AMENITIES:
                db.add(Lease(society_id=society_id, location_id=loc.id, status="active"))
                n_lease += 1
    db.flush()
    return {"clubhouse_amenities": n_amenity, "clubhouse_leases": n_lease}
