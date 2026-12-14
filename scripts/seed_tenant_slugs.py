"""Seed per-tenant subdomain slugs on societies. Idempotent.

A society's `slug` maps a hostname label to the tenant, e.g.
    le.bms.sribruhan.org → society whose slug is "le" (Lansum Etania).
The bare domain (no slug) keeps showing the all-tenants admin console.

Add new societies to SLUGS below (matched case-insensitively by name).
"""
from sqlalchemy import func, select

from app.db.session import admin_session
from app.models import Society

# society name (case-insensitive) → subdomain slug
SLUGS = {
    "Lansum Etania": "le",
}


def main() -> None:
    with admin_session() as db:
        for name, slug in SLUGS.items():
            soc = db.execute(
                select(Society).where(func.lower(Society.name) == name.lower())
            ).scalar_one_or_none()
            if soc is None:
                print(f"  skip: no society named {name!r}")
                continue
            if soc.slug == slug:
                print(f"  ok: {name} → {slug} (already set)")
                continue
            soc.slug = slug
            print(f"  set: {name} → {slug}")
        db.commit()
    print("done.")


if __name__ == "__main__":
    main()
