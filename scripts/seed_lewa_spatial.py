"""Seed LEWA's spatial spine (towers/floors/units) into the Lansum Etania society.

Usage:
    uv run python scripts/seed_lewa_spatial.py ["Society Name"]
Defaults to the society named "Lansum Etania".
"""
import sys

from sqlalchemy import select

from app.db.session import admin_session
from app.models import Society
from app.services.lewa_seed import seed_lewa_spatial


def main() -> None:
    name = sys.argv[1] if len(sys.argv) > 1 else "Lansum Etania"
    with admin_session() as db:
        society = db.execute(select(Society).where(Society.name == name)).scalars().first()
        if society is None:
            print(f"society not found: {name!r}")
            raise SystemExit(1)
        result = seed_lewa_spatial(db, society.id)
    print(f"seeded {name}: {result}")


if __name__ == "__main__":
    main()
