"""API over the locations model: drill-down, unit edit, common areas, assets."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.security import hash_password
from app.db.session import admin_session
from app.main import create_app
from app.models import Cluster, PlatformAdmin, Society, SubCluster
from app.services.lewa_seed import seed_lewa_spatial

ADMIN_MOBILE = "9000000003"
ADMIN_PIN = "2468"


@pytest.fixture
def client():
    return TestClient(create_app())


@pytest.fixture
def sid():
    with admin_session() as db:
        db.add(PlatformAdmin(mobile=ADMIN_MOBILE, password_hash=hash_password(ADMIN_PIN), display_name="IC"))
        soc = Society(name="LEWA-api2-test", city="Hyderabad")
        db.add(soc)
        db.flush()
        seed_lewa_spatial(db, soc.id)
        _id = str(soc.id)
    yield _id
    with admin_session() as db:
        db.execute(text("DELETE FROM societies WHERE id = :i"), {"i": _id})
        db.execute(text("DELETE FROM platform_admins WHERE mobile = :m"), {"m": ADMIN_MOBILE})


def _h(client):
    r = client.post("/api/v1/auth/admin/login", json={"mobile": ADMIN_MOBILE, "pin": ADMIN_PIN})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _first_unit_id(client, sid, h, cluster_code="A"):
    clusters = client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()
    cid = next(c["id"] for c in clusters if c["code"] == cluster_code)
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{cid}/floors", headers=h).json()
    return next(u["id"] for f in floors for u in f["units"])


def test_clusters_and_floors(client, sid):
    h = _h(client)
    clusters = {c["code"]: c for c in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    assert "CH" in clusters  # Clubhouse cluster
    assert clusters["E"]["unit_count"] == 120 and clusters["E"]["amenity_count"] == 4
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{clusters['E']['id']}/floors", headers=h).json()
    assert len(floors) == 22  # B2, B1, G, 1..19
    ground = next(f for f in floors if f["level_index"] == 0)
    amen = {u["code"]: u["name"] for u in ground["units"] if u["category"] != "living"}
    assert amen == {"EG05": "Creche", "EG06": "Supermarket"}
    basement = next(f for f in floors if f["level_index"] == -2)
    assert basement["code"] == "B2" and basement["units"] == []


def test_edit_unit(client, sid):
    h = _h(client)
    uid = _first_unit_id(client, sid, h)
    r = client.patch(
        f"/api/v1/admin/societies/{sid}/units/{uid}",
        json={"occupancy": "owner", "unit_type": "4BHK", "area_sqft": 4100}, headers=h,
    )
    assert r.status_code == 200
    assert r.json()["unit_type"] == "4BHK" and r.json()["occupancy"] == "owner"


def _ground_sub(sid, cluster_code="A"):
    with admin_session() as db:
        cl = db.execute(select(Cluster).where(Cluster.society_id == sid, Cluster.code == cluster_code)).scalar_one()
        return str(db.execute(
            select(SubCluster).where(SubCluster.cluster_id == cl.id, SubCluster.level_index == 0)
        ).scalar_one().id)


def test_floor_common_area(client, sid):
    h = _h(client)
    sub = _ground_sub(sid)
    r = client.get(f"/api/v1/admin/societies/{sid}/floors/{sub}/common", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["pct_of_floor"] == pytest.approx(25.0)
    codes = {c["type_code"] for c in body["children"]}
    assert {"electrical_shaft", "fire_shaft", "communication_shaft", "lobby"} <= codes


def test_asset_types_are_disciplines(client, sid):
    h = _h(client)
    types = client.get(f"/api/v1/admin/societies/{sid}/asset-types", headers=h).json()
    assert {t["code"] for t in types} == {"electrical", "mechanical", "furniture", "plumbing"}


def test_assets_on_unit_and_lobby(client, sid):
    h = _h(client)
    types = {t["code"]: t for t in client.get(f"/api/v1/admin/societies/{sid}/asset-types", headers=h).json()}
    uid = _first_unit_id(client, sid, h)
    assets = client.get(f"/api/v1/admin/societies/{sid}/locations/{uid}/assets", headers=h).json()
    # default named meters, typed by discipline
    assert {a["name"] for a in assets} == {"Electricity Meter", "Gas Meter"}
    elec = next(a for a in assets if a["name"] == "Electricity Meter")
    assert elec["type_code"] == "electrical"
    # edit BOTH name and type + identifier
    r = client.patch(
        f"/api/v1/admin/societies/{sid}/locations/{uid}/assets/{elec['id']}",
        json={"name": "Sub-meter", "type_id": types["mechanical"]["id"], "identifier": "EM-1"}, headers=h,
    )
    assert r.status_code == 200
    assert r.json()["name"] == "Sub-meter" and r.json()["type_code"] == "mechanical" and r.json()["identifier"] == "EM-1"

    # lobby furniture
    sub = _ground_sub(sid)
    common = client.get(f"/api/v1/admin/societies/{sid}/floors/{sub}/common", headers=h).json()
    lobby = next(c for c in common["children"] if c["type_code"] == "lobby")
    lobby_assets = client.get(f"/api/v1/admin/societies/{sid}/locations/{lobby['id']}/assets", headers=h).json()
    assert {a["name"] for a in lobby_assets} == {"Sofa Set", "Tea Table"}
    assert all(a["type_code"] == "furniture" for a in lobby_assets)


def test_clubhouse_amenities_and_lease(client, sid):
    h = _h(client)
    clusters = {c["code"]: c for c in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    ch = clusters["CH"]
    assert ch["unit_count"] == 0 and ch["amenity_space_count"] == 18
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{ch['id']}/floors", headers=h).json()
    ground = next(f for f in floors if f["level_index"] == 0)
    names = {a["name"]: a for a in ground["amenities"]}
    assert {"Restaurant", "Banquet Hall", "Lobby Lounge"} <= set(names)
    restaurant = names["Restaurant"]
    assert restaurant["leasable"] is True

    # edit the lessee
    r = client.put(
        f"/api/v1/admin/societies/{sid}/locations/{restaurant['id']}/lease",
        json={"lessee": "Barbeque Nation"}, headers=h,
    )
    assert r.status_code == 200 and r.json()["lessee"] == "Barbeque Nation"
    floors2 = client.get(f"/api/v1/admin/societies/{sid}/clusters/{ch['id']}/floors", headers=h).json()
    g2 = next(f for f in floors2 if f["level_index"] == 0)
    assert next(a for a in g2["amenities"] if a["name"] == "Restaurant")["lessee"] == "Barbeque Nation"


def test_laundry_lessee_visible_in_common(client, sid):
    h = _h(client)
    a_sub = None
    clusters = client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()
    a_id = next(c["id"] for c in clusters if c["code"] == "A")
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{a_id}/floors", headers=h).json()
    a_sub = next(f["sub_cluster_id"] for f in floors if f["level_index"] == -2)  # B2
    common = client.get(f"/api/v1/admin/societies/{sid}/floors/{a_sub}/common", headers=h).json()
    laundry = next(c for c in common["children"] if c["type_code"] == "laundry_room")
    assert laundry["leasable"] is True
    assert laundry["lessee"] == "Tower A Laundry Lessee"


def test_podium_blocks_and_amenities(client, sid):
    h = _h(client)
    clusters = {c["code"]: c for c in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    pod = clusters["POD"]
    assert pod["kind"] == "podium" and pod["amenity_space_count"] == 9
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{pod['id']}/floors", headers=h).json()
    assert {f["name"] for f in floors} == {"Block North", "Block East", "Block West", "Block South"}
    north = next(f for f in floors if f["code"] == "N")
    assert {a["name"] for a in north["amenities"]} == {"Basketball Court 1", "Basketball Court 2"}


def test_structure_crud(client, sid):
    h = _h(client)
    # create a cluster
    c = client.post(f"/api/v1/admin/societies/{sid}/clusters",
                    json={"code": "Z", "name": "New Block", "kind": "amenity_block"}, headers=h)
    assert c.status_code == 201
    cid = c.json()["id"]
    # add a sub-cluster
    s = client.post(f"/api/v1/admin/societies/{sid}/clusters/{cid}/sub-clusters",
                    json={"code": "L1", "name": "Level 1", "kind": "floor"}, headers=h)
    assert s.status_code == 201
    scid = s.json()["id"]
    # add an amenity to it
    a = client.post(f"/api/v1/admin/societies/{sid}/sub-clusters/{scid}/amenities",
                    json={"name": "Yoga Deck"}, headers=h)
    assert a.status_code == 201
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{cid}/floors", headers=h).json()
    assert floors[0]["amenities"][0]["name"] == "Yoga Deck"
    # edit the sub-cluster (rename + re-order)
    e = client.patch(f"/api/v1/admin/societies/{sid}/sub-clusters/{scid}",
                     json={"name": "Ground Level", "code": "G", "level_index": 0}, headers=h)
    assert e.status_code == 200 and e.json()["name"] == "Ground Level" and e.json()["code"] == "G"
    # edit the cluster (rename)
    ec = client.patch(f"/api/v1/admin/societies/{sid}/clusters/{cid}",
                      json={"name": "Renamed Block", "kind": "podium"}, headers=h)
    assert ec.status_code == 200 and ec.json()["name"] == "Renamed Block" and ec.json()["kind"] == "podium"
    # duplicate cluster code is rejected
    dup = client.patch(f"/api/v1/admin/societies/{sid}/clusters/{cid}",
                       json={"code": "E"}, headers=h)
    assert dup.status_code == 409
    # delete the cluster (cascades)
    assert client.delete(f"/api/v1/admin/societies/{sid}/clusters/{cid}", headers=h).status_code == 204
    after = {x["code"] for x in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    assert "Z" not in after


def test_cluster_building_lifts(client, sid):
    h = _h(client)
    clusters = {c["code"]: c for c in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    # Tower A: 2 passenger + 1 service = 3 lifts, prepopulated on the building location.
    b = client.get(f"/api/v1/admin/societies/{sid}/clusters/{clusters['A']['id']}/building", headers=h).json()
    assert b["asset_count"] == 3
    assets = client.get(f"/api/v1/admin/societies/{sid}/locations/{b['id']}/assets", headers=h).json()
    names = {a["name"] for a in assets}
    assert names == {"Passenger Lift 1", "Passenger Lift 2", "Service Lift 1"}
    assert next(a for a in assets if a["name"] == "Passenger Lift 1")["make"] == "Toshiba HS"
    assert next(a for a in assets if a["name"] == "Service Lift 1")["make"] == "Johnson"
    # Tower C: 3 passenger + 1 service = 4.
    bc = client.get(f"/api/v1/admin/societies/{sid}/clusters/{clusters['C']['id']}/building", headers=h).json()
    assert bc["asset_count"] == 4
    # add / edit / delete a building asset
    at = {t["code"]: t for t in client.get(f"/api/v1/admin/societies/{sid}/asset-types", headers=h).json()}
    added = client.post(f"/api/v1/admin/societies/{sid}/locations/{b['id']}/assets",
                        json={"type_id": at["mechanical"]["id"], "name": "Standby DG", "make": "Cummins"}, headers=h)
    assert added.status_code == 201
    aid = added.json()["id"]
    assert client.patch(f"/api/v1/admin/societies/{sid}/locations/{b['id']}/assets/{aid}",
                        json={"name": "Standby DG 500kVA"}, headers=h).json()["name"] == "Standby DG 500kVA"
    assert client.delete(f"/api/v1/admin/societies/{sid}/locations/{b['id']}/assets/{aid}", headers=h).status_code == 204


def test_location_detail_and_subcluster_assets(client, sid):
    h = _h(client)
    clusters = {c["code"]: c for c in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{clusters['A']['id']}/floors", headers=h).json()
    floor = next(f for f in floors if f["units"])
    unit = floor["units"][0]
    # unit location detail → carries unit attrs
    d = client.get(f"/api/v1/admin/societies/{sid}/locations/{unit['id']}", headers=h).json()
    assert d["unit"] is not None and d["unit"]["category"] == "living" and d["type_code"] == "unit"
    # common-area location detail → no unit, has child spaces (shafts)
    common = client.get(f"/api/v1/admin/societies/{sid}/floors/{floor['sub_cluster_id']}/common", headers=h).json()
    cd = client.get(f"/api/v1/admin/societies/{sid}/locations/{common['id']}", headers=h).json()
    assert cd["unit"] is None and len(cd["children"]) >= 4
    # sub-cluster equipment anchor (lazy) + add a floor-level asset
    b = client.get(f"/api/v1/admin/societies/{sid}/sub-clusters/{floor['sub_cluster_id']}/building", headers=h).json()
    assert b["asset_count"] == 0
    at = {t["code"]: t for t in client.get(f"/api/v1/admin/societies/{sid}/asset-types", headers=h).json()}
    added = client.post(f"/api/v1/admin/societies/{sid}/locations/{b['id']}/assets",
                        json={"type_id": at["electrical"]["id"], "name": "Corridor Lights"}, headers=h)
    assert added.status_code == 201
    b2 = client.get(f"/api/v1/admin/societies/{sid}/sub-clusters/{floor['sub_cluster_id']}/building", headers=h).json()
    assert b2["asset_count"] == 1
    # the equipment anchor must NOT leak into the floor's unit/amenity listing
    floors2 = client.get(f"/api/v1/admin/societies/{sid}/clusters/{clusters['A']['id']}/floors", headers=h).json()
    f2 = next(f for f in floors2 if f["sub_cluster_id"] == floor["sub_cluster_id"])
    assert b["id"] not in [u["id"] for u in f2["units"]] + [a["id"] for a in f2["amenities"]]


def test_can_set_common_space_category(client, sid):
    h = _h(client)
    clusters = {c["code"]: c for c in client.get(f"/api/v1/admin/societies/{sid}/clusters", headers=h).json()}
    floors = client.get(f"/api/v1/admin/societies/{sid}/clusters/{clusters['A']['id']}/floors", headers=h).json()
    unit = next(f for f in floors if f["units"])["units"][0]
    r = client.patch(f"/api/v1/admin/societies/{sid}/units/{unit['id']}",
                     json={"category": "common_space"}, headers=h)
    assert r.status_code == 200 and r.json()["category"] == "common_space"
    client.patch(f"/api/v1/admin/societies/{sid}/units/{unit['id']}", json={"category": "living"}, headers=h)


def test_amc_contract_coverage_schedule_and_service_log(client, sid):
    from datetime import date, timedelta

    h = _h(client)
    base = f"/api/v1/admin/societies/{sid}"
    tower = next(c for c in client.get(f"{base}/clusters", headers=h).json() if c["kind"] == "high_rise")
    bldg = client.get(f"{base}/clusters/{tower['id']}/building", headers=h).json()
    lifts = client.get(f"{base}/locations/{bldg['id']}/assets", headers=h).json()
    assert len(lifts) >= 2
    a1, a2 = lifts[0]["id"], lifts[1]["id"]

    # 1) create a first-class AMC contract
    c = client.post(f"{base}/amc-contracts", headers=h, json={
        "vendor": "Toshiba", "coverage": "comprehensive", "ppm_frequency": "quarterly", "status": "active",
    })
    assert c.status_code == 201 and c.json()["asset_count"] == 0
    cid = c.json()["id"]

    # 2) group two lifts under it (idempotent)
    d = client.post(f"{base}/amc-contracts/{cid}/assets", headers=h, json={"asset_ids": [a1, a2]}).json()
    assert d["asset_count"] == 2 and len(d["assets"]) == 2
    d2 = client.post(f"{base}/amc-contracts/{cid}/assets", headers=h, json={"asset_ids": [a1]}).json()
    assert d2["asset_count"] == 2  # already covered → no dup

    # 3) asset detail shows the contract; warranty is editable on the asset
    ad = client.get(f"{base}/assets/{a1}", headers=h).json()
    assert any(x["vendor"] == "Toshiba" for x in ad["contracts"])
    up = client.patch(f"{base}/assets/{a1}", headers=h,
                      json={"warranty_until": "2027-01-01", "warranty_provider": "Toshiba"}).json()
    assert up["warranty_until"] == "2027-01-01"

    # 4) two schedules — contract (quarterly) + inhouse (monthly) = "both"
    s_con = client.post(f"{base}/assets/{a1}/schedules", headers=h,
                        json={"source": "contract", "contract_id": cid, "frequency": "quarterly"})
    assert s_con.status_code == 201 and s_con.json()["next_due_on"] is None  # no events yet
    client.post(f"{base}/assets/{a1}/schedules", headers=h, json={"source": "inhouse", "frequency": "monthly"})

    # 5) log a completed vendor PPM → next-due derives from it (last + 91 days)
    ev = client.post(f"{base}/assets/{a1}/service-events", headers=h, json={
        "event_type": "ppm", "performed_by": "vendor", "vendor": "Toshiba", "restored_at": "2026-01-15T10:00:00Z",
    })
    assert ev.status_code == 201
    ad2 = client.get(f"{base}/assets/{a1}", headers=h).json()
    con_sched = next(s for s in ad2["schedules"] if s["source"] == "contract")
    inh_sched = next(s for s in ad2["schedules"] if s["source"] == "inhouse")
    assert con_sched["last_serviced_on"] == "2026-01-15"
    assert con_sched["next_due_on"] == (date(2026, 1, 15) + timedelta(days=91)).isoformat()
    assert inh_sched["next_due_on"] is None  # no in-house event yet

    # 6) breakdown, then a correction that supersedes it (append-only)
    bd = client.post(f"{base}/assets/{a1}/service-events", headers=h, json={
        "event_type": "breakdown", "performed_by": "vendor", "severity": "safety",
        "reported_at": "2026-02-01T08:00:00Z", "restored_at": "2026-02-01T12:00:00Z", "downtime_min": 240,
    }).json()
    corr = client.post(f"{base}/assets/{a1}/service-events", headers=h, json={
        "event_type": "breakdown", "performed_by": "vendor", "severity": "normal", "supersedes": bd["id"],
    }).json()
    events = client.get(f"{base}/assets/{a1}/service-events", headers=h).json()
    assert next(e for e in events if e["id"] == bd["id"])["superseded_by"] == corr["id"]

    # 7) remove one asset's coverage; delete contract cascades the rest
    assert client.delete(f"{base}/amc-contracts/{cid}/assets/{a2}", headers=h).status_code == 204
    assert client.get(f"{base}/amc-contracts/{cid}", headers=h).json()["asset_count"] == 1
    assert client.delete(f"{base}/amc-contracts/{cid}", headers=h).status_code == 204
    assert client.get(f"{base}/assets/{a1}", headers=h).json()["contracts"] == []


def test_tank_crud(client, sid):
    h = _h(client)
    base = f"/api/v1/admin/societies/{sid}"
    tower = next(c for c in client.get(f"{base}/clusters", headers=h).json() if c["kind"] == "high_rise")
    scid = client.get(f"{base}/clusters/{tower['id']}/floors", headers=h).json()[0]["sub_cluster_id"]

    # create a tank under a sub-cluster
    r = client.post(f"{base}/sub-clusters/{scid}/tanks", headers=h,
                    json={"code": "TSTK", "service": "raw", "capacity_kl": 100, "fill_sources": ["board", "borewell"]})
    assert r.status_code == 201 and r.json()["service"] == "raw"
    tid = r.json()["id"]

    # list + detail
    assert any(t["id"] == tid for t in client.get(f"{base}/tanks?sub_cluster_id={scid}", headers=h).json())
    d = client.get(f"{base}/tanks/{tid}", headers=h).json()
    assert float(d["capacity_kl"]) == 100 and d["fill_sources"] == ["board", "borewell"] and d["calibration_type"] == "none"

    # update: add linear calibration + rename + re-service
    u = client.patch(f"{base}/tanks/{tid}", headers=h,
                     json={"calibration_type": "linear", "full_level": 200, "name": "Raw Test", "service": "treated"}).json()
    assert u["calibration_type"] == "linear" and u["service"] == "treated" and u["name"] == "Raw Test"

    # bad enums rejected
    assert client.patch(f"{base}/tanks/{tid}", headers=h, json={"service": "lava"}).status_code == 422
    assert client.post(f"{base}/sub-clusters/{scid}/tanks", headers=h,
                       json={"code": "X", "service": "raw", "fill_sources": ["nope"]}).status_code == 422

    # delete via the location endpoint (tank_detail cascades)
    assert client.delete(f"{base}/locations/{tid}", headers=h).status_code == 204
    assert all(t["id"] != tid for t in client.get(f"{base}/tanks?sub_cluster_id={scid}", headers=h).json())


def test_reading_template_log_and_correction(client, sid):
    h = _h(client)
    base = f"/api/v1/admin/societies/{sid}"
    tower = next(c for c in client.get(f"{base}/clusters", headers=h).json() if c["kind"] == "high_rise")
    floor = next(f for f in client.get(f"{base}/clusters/{tower['id']}/floors", headers=h).json() if f["units"])
    unit = floor["units"][0]["id"]  # a location subject
    meter = client.get(f"{base}/locations/{unit}/assets", headers=h).json()[0]["id"]  # an asset subject

    # create template
    t = client.post(f"{base}/reading-templates", headers=h, json={"name": "Daily Water Reading", "cadence": "2-4h"})
    assert t.status_code == 201 and t.json()["item_count"] == 0
    tid = t.json()["id"]

    # bulk-add two items: a location (level/KL, range) + an asset (reading/KL)
    d = client.post(f"{base}/reading-templates/{tid}/items", headers=h, json={"items": [
        {"location_id": unit, "metric": "level", "unit": "KL", "min_value": 0, "max_value": 200},
        {"asset_id": meter, "metric": "reading", "unit": "KL"},
    ]}).json()
    items = d["items"]
    assert len(items) == 2
    loc_item = next(i for i in items if i["subject_kind"] == "location")
    ast_item = next(i for i in items if i["subject_kind"] == "asset")
    assert loc_item["last_value"] is None and float(loc_item["max_value"]) == 200

    # bad subject (both / neither) rejected
    assert client.post(f"{base}/reading-templates/{tid}/items", headers=h,
                       json={"items": [{"asset_id": meter, "location_id": unit, "metric": "x", "unit": "y"}]}).status_code == 422

    # submit a log → creates readings; taken_at flows onto each reading
    log = client.post(f"{base}/reading-templates/{tid}/logs", headers=h, json={
        "taken_at": "2026-07-04T06:10:00Z", "reader": "HK-2",
        "entries": [{"template_item_id": loc_item["id"], "value": 131.0},
                    {"template_item_id": ast_item["id"], "value": 4268.0}],
    }).json()
    assert log["reading_count"] == 2 and log["template_name"] == "Daily Water Reading"

    # template detail now prefills last_value
    det = client.get(f"{base}/reading-templates/{tid}", headers=h).json()
    assert any(i["last_value"] and float(i["last_value"]) == 131 for i in det["items"])

    # readings for the location subject
    rs = client.get(f"{base}/readings?location_id={unit}&metric=level", headers=h).json()
    assert len(rs) == 1 and float(rs[0]["value"]) == 131
    old_id = rs[0]["id"]

    # correct it → a new reading supersedes the old
    corr = client.post(f"{base}/readings", headers=h, json={
        "location_id": unit, "metric": "level", "unit": "KL", "value": 132.5,
        "taken_at": "2026-07-04T06:40:00Z", "supersedes": old_id,
    }).json()
    live = client.get(f"{base}/readings?location_id={unit}&metric=level", headers=h).json()
    assert len(live) == 1 and float(live[0]["value"]) == 132.5  # only the correction is live
    allr = client.get(f"{base}/readings?location_id={unit}&metric=level&include_superseded=true", headers=h).json()
    assert len(allr) == 2
    assert next(r for r in allr if r["id"] == old_id)["superseded_by"] == corr["id"]

    # logs list + detail
    logs = client.get(f"{base}/reading-logs", headers=h).json()
    assert any(lg["id"] == log["id"] and lg["reading_count"] == 2 for lg in logs)
    assert client.get(f"{base}/reading-logs/{log['id']}", headers=h).json()["reading_count"] == 2


def test_asset_extended_attributes(client, sid):
    h = _h(client)
    base = f"/api/v1/admin/societies/{sid}"
    tower = next(c for c in client.get(f"{base}/clusters", headers=h).json() if c["kind"] == "high_rise")
    floor = next(f for f in client.get(f"{base}/clusters/{tower['id']}/floors", headers=h).json() if f["units"])
    aid = client.get(f"{base}/locations/{floor['units'][0]['id']}/assets", headers=h).json()[0]["id"]

    # add a numeric + an enum attribute
    a1 = client.post(f"{base}/assets/{aid}/attributes", headers=h,
                     json={"label": "Rated Voltage", "value_type": "number", "unit": "V", "value": "415"})
    assert a1.status_code == 201 and a1.json()["unit"] == "V"
    a2 = client.post(f"{base}/assets/{aid}/attributes", headers=h,
                     json={"label": "Mode", "value_type": "enum", "options": ["auto", "manual"], "value": "auto"})
    assert a2.status_code == 201 and a2.json()["options"] == ["auto", "manual"]

    # list
    assert len(client.get(f"{base}/assets/{aid}/attributes", headers=h).json()) == 2
    # edit value
    up = client.patch(f"{base}/assets/{aid}/attributes/{a1.json()['id']}", headers=h, json={"value": "430"})
    assert up.json()["value"] == "430"
    # bad type rejected
    assert client.post(f"{base}/assets/{aid}/attributes", headers=h, json={"label": "x", "value_type": "lava"}).status_code == 422
    # delete
    assert client.delete(f"{base}/assets/{aid}/attributes/{a2.json()['id']}", headers=h).status_code == 204
    assert len(client.get(f"{base}/assets/{aid}/attributes", headers=h).json()) == 1


def test_society_asset_search(client, sid):
    h = _h(client)
    base = f"/api/v1/admin/societies/{sid}"
    # search finds the seeded lifts across towers; each carries its location context
    lifts = client.get(f"{base}/assets", headers=h, params={"q": "lift"}).json()
    assert len(lifts) == 28  # LEWA lift register
    assert all("Lift" in (a["name"] or "") for a in lifts)
    assert lifts[0]["location_name"] and lifts[0]["type_label"] == "Mechanical"
    # search by make narrows to Toshiba passenger lifts
    toshiba = client.get(f"{base}/assets", headers=h, params={"q": "Toshiba"}).json()
    assert 0 < len(toshiba) < 28


def test_add_asset_with_name_and_type(client, sid):
    h = _h(client)
    types = {t["code"]: t for t in client.get(f"/api/v1/admin/societies/{sid}/asset-types", headers=h).json()}
    sub = _ground_sub(sid)
    common = client.get(f"/api/v1/admin/societies/{sid}/floors/{sub}/common", headers=h).json()
    shaft = next(c for c in common["children"] if c["type_code"] == "electrical_shaft")
    a = client.post(
        f"/api/v1/admin/societies/{sid}/locations/{shaft['id']}/assets",
        json={"type_id": types["electrical"]["id"], "name": "DB Panel", "identifier": "DB-1"}, headers=h,
    )
    assert a.status_code == 201 and a.json()["name"] == "DB Panel"
