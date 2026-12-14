"""Create electrical light assets on every floor's Common Area in the E block (Tower Eldora).

Per floor (Common Area location):
  18 × "LED 6inch 18W"   (each a distinct asset)
   2 × "18W 11Inch LED"
   2 × "20W Tubelight"
All Electrical discipline. Idempotent by (location, identifier).

Usage:
    uv run python scripts/seed_e_block_lights.py [CLUSTER_CODE] ["Society Name"]
Defaults: CLUSTER_CODE="Eldora"  (the renamed E block), Society="Lansum Etania".
"""
import sys
from datetime import date

from sqlalchemy import select

from app.db.session import admin_session
from app.models import Asset, Cluster, Location, LocationType, Society, SubCluster
from app.services.provisioning import ensure_asset_types
from app.services.spatial import floor_code

# (asset name, count per floor, identifier tag)
LIGHTS: list[tuple[str, int, str]] = [
    ("LED 6inch 18W", 18, "LED6"),
    ("18W 11Inch LED", 2, "LED11"),
    ("20W Tubelight", 2, "TUBE"),
]

# Under manufacturer warranty (no AMC yet). Provider unknown → left blank.
WARRANTY_UNTIL = date(2026, 12, 31)


def main() -> None:
    cluster_code = sys.argv[1] if len(sys.argv) > 1 else "Eldora"
    society_name = sys.argv[2] if len(sys.argv) > 2 else "Lansum Etania"

    with admin_session() as db:
        society = db.execute(select(Society).where(Society.name == society_name)).scalars().first()
        if society is None:
            print(f"society not found: {society_name!r}")
            raise SystemExit(1)
        sid = society.id

        cluster = db.scalar(select(Cluster).where(Cluster.society_id == sid, Cluster.code == cluster_code))
        if cluster is None:
            codes = [c.code for c in db.execute(select(Cluster).where(Cluster.society_id == sid)).scalars()]
            print(f"cluster {cluster_code!r} not found. available: {codes}")
            raise SystemExit(1)

        c_code, c_name = cluster.code, cluster.name
        electrical = ensure_asset_types(db, sid)["electrical"]
        ca_type = db.scalar(select(LocationType.id).where(LocationType.society_id == sid, LocationType.code == "common_area"))

        subs = db.execute(
            select(SubCluster).where(SubCluster.society_id == sid, SubCluster.cluster_id == cluster.id)
            .order_by(SubCluster.level_index)
        ).scalars().all()

        created, skipped, floors, warranted = 0, 0, 0, 0
        for sub in subs:
            common = db.scalar(select(Location).where(
                Location.society_id == sid, Location.sub_cluster_id == sub.id, Location.type_id == ca_type
            ))
            if common is None:
                print(f"  ! no common area for {sub.code} — skipped floor")
                continue
            floors += 1
            existing = {
                a.identifier: a for a in db.execute(
                    select(Asset).where(Asset.location_id == common.id)
                ).scalars() if a.identifier
            }
            fcode = floor_code(sub.level_index)
            for name, count, tag in LIGHTS:
                for i in range(1, count + 1):
                    ident = f"{cluster.code}-{fcode}-{tag}-{i:02d}"
                    a = existing.get(ident)
                    if a is not None:
                        skipped += 1
                        if a.warranty_until != WARRANTY_UNTIL:  # backfill warranty
                            a.warranty_until = WARRANTY_UNTIL
                            warranted += 1
                        continue
                    db.add(Asset(
                        society_id=sid, location_id=common.id, type_id=electrical.id,
                        name=name, identifier=ident, mobility=electrical.mobility, status="active",
                        warranty_until=WARRANTY_UNTIL,
                    ))
                    created += 1
                    warranted += 1
        db.flush()

    print(f"{c_code} ({c_name}): {floors} floors · created {created} · skipped {skipped} · warranty set on {warranted} (until {WARRANTY_UNTIL})")


if __name__ == "__main__":
    main()
