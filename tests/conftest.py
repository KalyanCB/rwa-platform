"""Test fixtures.

Tests run against a DEDICATED `rwa_test` database (created + migrated here), so
the destructive per-test cleanup can never touch the dev/demo data in `rwa`.
The env overrides are set at import time — before any app module builds its
engines — so `get_settings()` picks up the test URLs on first use.
"""
import os
import subprocess
from pathlib import Path

_SUPER = "postgresql+psycopg://rwa:rwa@localhost:5432"
TEST_DB = os.environ.get("TEST_DB_NAME", "rwa_test")

os.environ["MIGRATION_DATABASE_URL"] = f"{_SUPER}/{TEST_DB}"
os.environ["DATABASE_URL"] = f"postgresql+psycopg://rwa_app:rwa_app@localhost:5432/{TEST_DB}"

import pytest  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402

from app.db.session import admin_session  # noqa: E402
from app.models import Membership, Person, Society  # noqa: E402

_REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session", autouse=True)
def _prepare_test_db():
    # Create the test DB if it doesn't exist (roles are cluster-wide, so rwa_app carries over).
    root = create_engine(f"{_SUPER}/rwa", isolation_level="AUTOCOMMIT")
    with root.connect() as c:
        exists = c.execute(
            text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": TEST_DB}
        ).scalar()
        if not exists:
            c.execute(text(f'CREATE DATABASE "{TEST_DB}"'))
    root.dispose()

    # Migrate the test DB to head.
    subprocess.run(["alembic", "upgrade", "head"], check=True, cwd=_REPO_ROOT, env=os.environ)
    yield


@pytest.fixture
def seeded():
    """Two societies via the admin (RLS-bypassing) connection.

      society Alpha: person P (shared)
      society Beta:  person P (shared) + person Q (Beta-only)
    """
    with admin_session() as s:
        alpha = Society(name="Alpha Society", city="Hyderabad")
        beta = Society(name="Beta Society", city="Hyderabad")
        s.add_all([alpha, beta])
        s.flush()

        p = Person(display_name="Shared Person", phone="+910000000001")
        q = Person(display_name="Beta-only Person", phone="+910000000002")
        s.add_all([p, q])
        s.flush()

        s.add_all(
            [
                Membership(society_id=alpha.id, person_id=p.id, tier="field",
                           employer="facilities_agency", department="mep"),
                Membership(society_id=beta.id, person_id=p.id, tier="field",
                           employer="facilities_agency", department="mep"),
                Membership(society_id=beta.id, person_id=q.id, tier="field",
                           employer="security_agency", department="security"),
            ]
        )
        ids = {"alpha": alpha.id, "beta": beta.id, "p": p.id, "q": q.id}

    yield ids

    with admin_session() as s:
        s.execute(text("DELETE FROM memberships"))
        s.execute(text("DELETE FROM persons"))
        s.execute(text("DELETE FROM societies"))
