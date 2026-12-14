"""LEWA seed under the locations model: unit-locations, common spaces, assets."""
import pytest
from sqlalchemy import func, select, text

from app.db.session import admin_session, tenant_session
from app.models import Asset, Cluster, Lease, Location, LocationType, Society, SubCluster, UnitDetail
from app.services.lewa_seed import seed_lewa_spatial


@pytest.fixture
def lewa():
    with admin_session() as db:
        soc = Society(name="LEWA-loc-test", city="Hyderabad")
        db.add(soc)
        db.flush()
        summary = seed_lewa_spatial(db, soc.id)
        sid = soc.id
    yield sid, summary
    with admin_session() as db:
        db.execute(text("DELETE FROM societies WHERE id = :i"), {"i": str(sid)})


def _unit_type(db):
    return db.scalar(select(LocationType.id).where(LocationType.code == "unit"))


def test_seed_summary(lewa):
    _, summary = lewa
    assert summary["clusters"] == 9  # 7 towers + Clubhouse + Podium
    assert summary["podium_blocks"] == 4  # N/E/W/S
    assert summary["podium_amenities"] == 9
    assert summary["units"] == 556
    assert summary["common_areas"] == 154  # 7 towers × 22 (G+1..19 + B1 + B2)
    assert summary["service_spaces"] == 616  # 4 (3 shafts + garbage chute) × 154
    assert summary["lobbies"] == 7  # a Lobby per Ground floor
    assert summary["csp_rooms"] == 7  # one per B1
    assert summary["visitor_parkings"] == 14  # 2 per B1
    assert summary["laundry_rooms"] == 7  # one per B2
    assert summary["unit_assets"] == 1112  # electricity + gas per unit
    assert summary["clubhouse_amenities"] == 18
    assert summary["clubhouse_leases"] == 4


def test_basements_have_no_units(lewa):
    sid, _ = lewa
    with admin_session() as db:
        a = db.execute(select(Cluster).where(Cluster.society_id == sid, Cluster.code == "A")).scalar_one()
        basements = db.execute(
            select(SubCluster).where(SubCluster.cluster_id == a.id, SubCluster.level_index < 0)
        ).scalars().all()
        assert {s.code for s in basements} == {"B1", "B2"}
        # a garbage chute exists on every A common area (incl basements)
        gc = db.scalar(select(func.count()).select_from(Location).join(
            LocationType, LocationType.id == Location.type_id
        ).where(Location.cluster_id == a.id, LocationType.code == "garbage_chute"))
        assert gc == 22  # G,1..19,B1,B2


def test_laundry_is_leased_per_tower(lewa):
    sid, _ = lewa
    with admin_session() as db:
        laundry_type = db.scalar(select(LocationType.id).where(LocationType.code == "laundry_room"))
        rows = db.execute(
            select(Location.code, Lease.lessee)
            .join(Lease, Lease.location_id == Location.id)
            .where(Location.society_id == sid, Location.type_id == laundry_type)
        ).all()
        assert len(rows) == 7  # one per tower B2
        lessees = {lessee for _, lessee in rows}
        assert len(lessees) == 7  # every tower a separate lessee
        assert all("Laundry" in (le or "") for le in lessees)


def test_clubhouse_amenities(lewa):
    sid, _ = lewa
    with admin_session() as db:
        ch = db.execute(select(Cluster).where(Cluster.society_id == sid, Cluster.code == "CH")).scalar_one()
        assert ch.kind == "clubhouse"
        names = {loc.name for loc in db.execute(
            select(Location).where(Location.cluster_id == ch.id, Location.name.isnot(None))
        ).scalars()}
        assert {"Restaurant", "Gym", "Swimming Pool", "Theater", "Co-working"} <= names
        # clubhouse has floors G..7 + B1 + B2, no units
        units = db.scalar(select(func.count()).select_from(Location).join(
            LocationType, LocationType.id == Location.type_id
        ).where(Location.cluster_id == ch.id, LocationType.code == "unit"))
        assert units == 0


def test_unit_location_counts(lewa):
    sid, _ = lewa
    with admin_session() as db:
        ut = _unit_type(db)
        total = db.scalar(select(func.count()).select_from(Location).where(Location.society_id == sid, Location.type_id == ut))
        assert total == 556
        for code, n in [("A", 40), ("C", 80), ("D", 98), ("E", 120)]:
            cl = db.execute(select(Cluster).where(Cluster.society_id == sid, Cluster.code == code)).scalar_one()
            got = db.scalar(select(func.count()).select_from(Location).where(Location.cluster_id == cl.id, Location.type_id == ut))
            assert got == n, code


def test_e_amenity_repurposes_live_in_unit_detail(lewa):
    sid, _ = lewa
    with admin_session() as db:
        rows = db.execute(
            select(Location.code, UnitDetail.name, UnitDetail.category)
            .join(UnitDetail, UnitDetail.location_id == Location.id)
            .where(Location.society_id == sid, UnitDetail.category != "living")
            .order_by(Location.code)
        ).all()
        got = {c: (n, cat) for c, n, cat in rows}
        assert got == {
            "EG05": ("Creche", "amenity"),
            "EG06": ("Supermarket", "commercial"),
            "E0105": ("Library", "amenity"),
            "E0106": ("Yoga Room", "amenity"),
        }


def test_common_area_is_quarter_of_floor(lewa):
    sid, _ = lewa
    with admin_session() as db:
        ut = _unit_type(db)
        ca_type = db.scalar(select(LocationType.id).where(LocationType.code == "common_area"))
        # pick an A-tower common area (2 units × 4085 = 8170 → 25% = 2042.5)
        cl = db.execute(select(Cluster).where(Cluster.society_id == sid, Cluster.code == "A")).scalar_one()
        ca = db.execute(
            select(Location)
            .join(SubCluster, SubCluster.id == Location.sub_cluster_id)
            .where(Location.cluster_id == cl.id, Location.type_id == ca_type, SubCluster.level_index >= 1)
            .limit(1)
        ).scalar_one()
        floor_units = db.scalar(
            select(func.sum(Location.area_sqft)).where(
                Location.sub_cluster_id == ca.sub_cluster_id, Location.type_id == ut
            )
        )
        assert float(ca.area_sqft) == pytest.approx(float(floor_units) * 0.25)


def test_ground_lobby_has_furniture(lewa):
    sid, _ = lewa
    with admin_session() as db:
        lobby_type = db.scalar(select(LocationType.id).where(LocationType.code == "lobby"))
        a_cluster = db.execute(select(Cluster).where(Cluster.society_id == sid, Cluster.code == "A")).scalar_one()
        lobby = db.execute(
            select(Location).where(Location.cluster_id == a_cluster.id, Location.type_id == lobby_type)
        ).scalar_one()
        assets = db.execute(select(Asset).where(Asset.location_id == lobby.id)).scalars().all()
        by_name = {a.name: a for a in assets}
        assert "Sofa Set" in by_name
        assert by_name["Sofa Set"].attrs == {"config": "3+1+1"}
        assert "Tea Table" in by_name


def test_locations_tenant_isolated(lewa):
    sid, _ = lewa
    with tenant_session(sid) as db:
        assert db.scalar(select(func.count()).select_from(Location)) > 0
    with admin_session() as db:
        other = Society(name="LEWA-loc-other")
        db.add(other)
        db.flush()
        oid = other.id
    try:
        with tenant_session(oid) as db:
            assert db.scalar(select(func.count()).select_from(Location)) == 0
    finally:
        with admin_session() as db:
            db.execute(text("DELETE FROM societies WHERE id = :i"), {"i": str(oid)})
