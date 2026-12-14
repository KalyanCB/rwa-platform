"""Increment 2a: platform-admin auth + tenant registration through the API."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.security import hash_password
from app.db.session import admin_session
from app.main import create_app
from app.models import Membership, PlatformAdmin

ADMIN_MOBILE = "9620199899"
ADMIN_PIN = "1211"


@pytest.fixture
def client():
    return TestClient(create_app())


@pytest.fixture
def platform_admin():
    with admin_session() as db:
        db.add(
            PlatformAdmin(
                mobile=ADMIN_MOBILE,
                password_hash=hash_password(ADMIN_PIN),
                display_name="Test IC",
            )
        )
    yield
    with admin_session() as db:
        db.execute(text("DELETE FROM memberships"))
        db.execute(text("DELETE FROM persons"))
        db.execute(text("DELETE FROM societies"))
        db.execute(text("DELETE FROM platform_admins"))


def _login(client) -> str:
    resp = client.post(
        "/api/v1/auth/admin/login", json={"mobile": ADMIN_MOBILE, "pin": ADMIN_PIN}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def test_login_rejects_bad_pin(client, platform_admin):
    resp = client.post(
        "/api/v1/auth/admin/login", json={"mobile": ADMIN_MOBILE, "pin": "9999"}
    )
    assert resp.status_code == 401


def test_register_requires_auth(client, platform_admin):
    resp = client.post("/api/v1/admin/societies", json={"name": "X", "admin": {"display_name": "A"}})
    assert resp.status_code in (401, 403)


def test_register_society_creates_tenant_and_admin_membership(client, platform_admin):
    token = _login(client)
    payload = {
        "name": "Lansum Etania",
        "city": "Hyderabad",
        "admin": {"display_name": "Kalyan (CRM)", "email": "crm@lewa.io", "phone": "+919000000000"},
    }
    resp = client.post(
        "/api/v1/admin/societies", json=payload, headers={"Authorization": f"Bearer {token}"}
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["society"]["name"] == "Lansum Etania"
    assert body["society"]["timezone"] == "Asia/Kolkata"
    society_id = body["society"]["id"]

    # A management-tier admin membership was provisioned for the new society.
    with admin_session() as db:
        m = db.execute(
            select(Membership).where(Membership.society_id == society_id)
        ).scalar_one()
        assert m.tier == "management"
        assert m.department == "admin"
        assert m.employer == "association"

    # And it shows up in the platform listing.
    listing = client.get("/api/v1/admin/societies", headers={"Authorization": f"Bearer {token}"})
    assert listing.status_code == 200
    assert any(s["id"] == society_id for s in listing.json())


def test_list_requires_auth(client, platform_admin):
    assert client.get("/api/v1/admin/societies").status_code in (401, 403)
