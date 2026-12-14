"""Seed the 7 domestic-water sumps (Basement 2 › Domestic Water Tanks). Idempotent by code.

Each sump = location(type=tank) + tank_detail (service, capacity, fill-sources).
Stock/levels are NOT seeded — they come from readings later.
"""
from decimal import Decimal

from sqlalchemy import select

from app.db.session import admin_session
from app.models import Cluster, Location, Society, SubCluster, TankDetail
from app.services.provisioning import ensure_location_types

# code, service, capacity_kl, fill_sources
SUMPS = [
    ("R1", "raw", 135, ["board", "borewell", "tanker"]),
    ("R2", "raw", 135, ["board", "borewell", "tanker"]),
    ("M2", "raw", 90, ["board", "borewell", "tanker"]),
    ("T1", "treated", 140, ["board", "wtp", "e1pump"]),
    ("T2", "treated", 140, ["board", "wtp", "e1pump"]),
    ("M1", "municipal", 90, ["board", "e1pump"]),
    ("E1", "emergency", 23, ["board"]),
]


def main() -> None:
    with admin_session() as db:
        sid = db.scalar(select(Society.id).where(Society.name == "Lansum Etania"))
        b2 = db.scalar(select(Cluster).where(Cluster.society_id == sid, Cluster.code == "B2"))
        dwt = db.scalar(select(SubCluster).where(SubCluster.cluster_id == b2.id, SubCluster.code == "DWT"))
        tank_type = ensure_location_types(db, sid)["tank"]

        have = {
            loc.code for loc in db.execute(
                select(Location).where(Location.sub_cluster_id == dwt.id, Location.type_id == tank_type.id)
            ).scalars() if loc.code
        }
        created = []
        for i, (code, service, cap, fills) in enumerate(SUMPS):
            if code in have:
                continue
            loc = Location(
                society_id=sid, type_id=tank_type.id, cluster_id=b2.id, sub_cluster_id=dwt.id,
                code=code, name=f"{code} · {service.title()} Sump", position_index=i, display_order=i,
            )
            db.add(loc)
            db.flush()
            db.add(TankDetail(
                society_id=sid, location_id=loc.id, service=service,
                capacity_kl=Decimal(cap), fill_sources=fills,
            ))
            created.append((code, service, cap))
        db.flush()
        total_cap = db.scalar(
            select(TankDetail.capacity_kl).where(TankDetail.society_id == sid)
        )  # noqa: F841 (placeholder to keep session open)
        print(f"created {len(created)} sumps:")
        for c, s, cap in created:
            print(f"  {c:4} {s:10} {cap} KL")


if __name__ == "__main__":
    main()
