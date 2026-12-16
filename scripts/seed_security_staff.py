"""One-off: add Lansum Etania security staff (tier=staff, employer=Kapstone).

PIN = last 4 digits of the mobile. Idempotent: skips a phone that already exists.
Run inside the api container:  python /app/scripts/seed_security_staff.py
"""
from __future__ import annotations

import datetime as dt
from uuid import UUID

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import admin_session
from app.models import Membership, Person

SOCIETY_ID = UUID("c450fe56-5ce5-4e67-9ee4-ac6504f55c57")  # Lansum Etania
EMPLOYER = "Kapstone"

# (name, phone, role)
PEOPLE = [
    ("Pasham Srikanth", "9908859850", "Security Officer"),
    ("Papu", "8143128241", "ASO"),
    ("Santosh", "8052707319", "ASO"),
    ("Vijay Shankar", "7032437958", "ASO"),
]


def run() -> None:
    with admin_session() as db:
        for name, phone, role in PEOPLE:
            existing = db.execute(select(Person).where(Person.phone == phone)).scalar_one_or_none()
            if existing is not None:
                print(f"[skip] {name} {phone} — person already exists ({existing.id})")
                continue
            person = Person(display_name=name, phone=phone)
            db.add(person)
            db.flush()
            m = Membership(
                society_id=SOCIETY_ID, person_id=person.id, tier="staff",
                auth_kind="pin", role=role, status="active", employer=EMPLOYER,
                pin_hash=hash_password(phone[-4:]), pin_set_at=dt.datetime.now(dt.timezone.utc),
            )
            db.add(m)
            db.flush()
            print(f"[ok]   {name} {phone} — {role}, membership {m.id}, PIN=last4")
    print("done")


if __name__ == "__main__":
    run()
