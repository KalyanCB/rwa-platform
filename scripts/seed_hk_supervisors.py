"""One-off: add Lansum Etania HK Supervisors (tier=staff, role='HK Supervisor').

PIN = last 4 digits of the mobile. Idempotent: skips a phone that already exists.
Run inside the api container:  python /app/scripts/seed_hk_supervisors.py
"""
from __future__ import annotations

from uuid import UUID

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import admin_session
from app.models import Membership, Person

SOCIETY_ID = UUID("c450fe56-5ce5-4e67-9ee4-ac6504f55c57")  # Lansum Etania

PEOPLE = [
    ("R Srinivas", "9959552573"),
    ("G Santhoshi", "9704347639"),
    ("R Anji", "7036107005"),
    ("Ajay", "7287055156"),
]


def run() -> None:
    import datetime as dt
    with admin_session() as db:
        for name, phone in PEOPLE:
            existing = db.execute(select(Person).where(Person.phone == phone)).scalar_one_or_none()
            if existing is not None:
                print(f"[skip] {name} {phone} — person already exists ({existing.id})")
                continue
            person = Person(display_name=name, phone=phone)
            db.add(person)
            db.flush()
            m = Membership(
                society_id=SOCIETY_ID, person_id=person.id, tier="staff",
                auth_kind="pin", role="HK Supervisor", status="active", employer="RevolutionaRe",
                pin_hash=hash_password(phone[-4:]), pin_set_at=dt.datetime.now(dt.timezone.utc),
            )
            db.add(m)
            db.flush()
            print(f"[ok]   {name} {phone} — membership {m.id}, PIN=last4")
    print("done")


if __name__ == "__main__":
    run()
