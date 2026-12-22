"""Seed the Garden & Landscaping location structure (the 44 MMR sections). Idempotent.

Reuses the spatial model: each of the 7 towers (A-G) gets a Podium sub-cluster + its
N/E/W/S garden locations (28), and the 16 common / amenity areas attach to the shared
Podium (POD) cluster directly. Re-running skips rows that already exist.

    python scripts/seed_garden_locations.py ["Society Name"]
"""
import sys

from sqlalchemy import func, select

from app.db.session import admin_session
from app.models import Cluster, GardenLocation, Society, SubCluster

# tower cluster code -> block letter
TOWERS = [("Areva", "A"), ("Bhaskara", "B"), ("Ciro", "C"), ("D", "D"),
          ("Eldora", "E"), ("F", "F"), ("G", "G")]
DIRS = [("N", "North"), ("E", "East"), ("W", "West"), ("S", "South")]

# common / amenity areas (MMR S29-S44) -> attached to the POD cluster directly.
# Non-tower-pattern areas (incl. the E-block amenities) live under Podium common.
COMMON = [
    ("CH-N", "Clubhouse – North", "Clubhouse landscape"),
    ("CH-S", "Clubhouse – South", "Clubhouse landscape"),
    ("CENT-LAWN", "Central Lawn", "Lawn"),
    ("KIDS", "Kids Play Area", "Play area"),
    ("E-YOGA", "E Block – Yoga Lawn", "Lawn"),
    ("E-TENNIS-WALL", "E Block – Tennis Court Boundary Wall", "Boundary wall planting"),
    ("E-TEMPLE-WALL", "E Block – Temple Boundary Wall", "Boundary wall planting"),
    ("TEMPLE", "Temple Space", "Temple landscape"),
    ("TEMPLE-CRICKET", "Temple – Cricket Net", "Sports edge"),
    ("GATE3", "Gate 3 – Clubhouse", "Gate landscape"),
    ("AMPHI", "Main Gate – Amphitheater", "Gate landscape"),
    ("VIS-PARK", "Main Gate – Visitor Parking", "Parking edge"),
    ("ENT-L", "Main Entrance – Left", "Entrance landscape"),
    ("ENT-M", "Main Entrance – Middle", "Entrance landscape"),
    ("ENT-R", "Main Entrance – Right", "Entrance landscape"),
    ("DOGPARK", "Dog Park", "Pet area"),
]


def main() -> None:
    society_name = sys.argv[1] if len(sys.argv) > 1 else "Lansum Etania"
    created_loc = created_pod = 0

    with admin_session() as db:
        soc = db.execute(
            select(Society).where(func.lower(Society.name) == society_name.lower())
        ).scalar_one_or_none()
        if soc is None:
            print(f"  skip: no society named {society_name!r}")
            return
        sid = soc.id

        clusters = {c.code: c for c in db.execute(
            select(Cluster).where(Cluster.society_id == sid)).scalars().all()}
        existing = {code for (code,) in db.execute(
            select(GardenLocation.code).where(GardenLocation.society_id == sid)).all()}

        def add_loc(code, name, area_type, cluster_id, sub_cluster_id, order):
            nonlocal created_loc
            if code in existing:
                return
            db.add(GardenLocation(society_id=sid, cluster_id=cluster_id, sub_cluster_id=sub_cluster_id,
                                  code=code, name=name, area_type=area_type, display_order=order))
            existing.add(code)
            created_loc += 1

        # Towers -> podium sub-cluster + N/E/W/S
        for order_t, (tcode, letter) in enumerate(TOWERS):
            tc = clusters.get(tcode)
            if tc is None:
                print(f"  !! missing tower cluster {tcode!r}, skipping")
                continue
            pod = db.execute(select(SubCluster).where(
                SubCluster.cluster_id == tc.id, SubCluster.kind == "podium")).scalar_one_or_none()
            if pod is None:
                maxlvl = max([s.level_index for s in db.execute(
                    select(SubCluster).where(SubCluster.cluster_id == tc.id)).scalars().all()] + [0])
                pod = SubCluster(society_id=sid, cluster_id=tc.id, code="POD",
                                 name=f"{letter} Block Podium", kind="podium",
                                 level_index=maxlvl + 1, display_order=50)
                db.add(pod); db.flush(); created_pod += 1
            for i, (d, dname) in enumerate(DIRS):
                add_loc(f"{letter}-{d}", f"{letter} Block – {dname}", "Block periphery",
                        tc.id, pod.id, order_t * 10 + i)

        # Common areas -> POD cluster directly (sub_cluster null)
        pod_cluster = clusters.get("POD")
        if pod_cluster is None:
            print("  !! missing POD cluster — common areas not seeded")
        else:
            for i, (code, name, atype) in enumerate(COMMON):
                add_loc(code, name, atype, pod_cluster.id, None, 100 + i)

        db.commit()

    print(f"done. podium_sub_clusters_created={created_pod} locations_created={created_loc}")


if __name__ == "__main__":
    main()
