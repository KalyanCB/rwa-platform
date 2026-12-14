"""Podium cluster — directional blocks (N/E/W/S) with open amenities."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Cluster, Location, SubCluster
from app.services.provisioning import ensure_location_types

# block code -> (name, [amenity names])
BLOCKS: list[tuple[str, str, list[str]]] = [
    ("N", "Block North", ["Basketball Court 1", "Basketball Court 2"]),
    ("E", "Block East", ["Tennis Court", "Cricket Nets"]),
    ("W", "Block West", ["HT Yard", "HT Panel Room"]),
    ("S", "Block South", ["Central Park", "Children Play Area", "Temple"]),
]


def provision_podium(db: Session, society_id) -> dict[str, int]:
    ltypes = ensure_location_types(db, society_id)
    amenity_type = ltypes["amenity"]

    cluster = db.scalar(select(Cluster).where(Cluster.society_id == society_id, Cluster.code == "POD"))
    if cluster is None:
        cluster = Cluster(
            society_id=society_id, code="POD", name="Podium", kind="podium",
            level_min=0, level_max=0, basement_count=0, template_id=None, display_order=98,
        )
        db.add(cluster)
        db.flush()

    n_blocks = n_amenity = 0
    for i, (code, name, amenities) in enumerate(BLOCKS):
        sub = db.scalar(
            select(SubCluster).where(SubCluster.cluster_id == cluster.id, SubCluster.code == code)
        )
        if sub is None:
            sub = SubCluster(
                society_id=society_id, cluster_id=cluster.id, code=code, name=name,
                kind="block", level_index=i, display_order=i,
            )
            db.add(sub)
            db.flush()
            n_blocks += 1
        for j, aname in enumerate(amenities):
            db.add(Location(
                society_id=society_id, type_id=amenity_type.id, cluster_id=cluster.id, sub_cluster_id=sub.id,
                code=f"POD-{code}-{j + 1:02d}", name=aname, position_index=j, display_order=j,
            ))
            n_amenity += 1
    db.flush()
    return {"podium_blocks": n_blocks, "podium_amenities": n_amenity}
