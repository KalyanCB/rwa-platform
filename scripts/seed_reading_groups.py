"""Group reading templates under section labels (stored in template.attrs.group). Idempotent.

Lets the Readings screen show templates under headings (e.g. "Water Readings") instead of
one flat list. Add a society's templates to GROUPS below; matched by name (case-insensitive).
"""
from sqlalchemy import func, select

from app.db.session import admin_session
from app.models import ReadingTemplate

# group label -> template names that belong under it.
# NOTE: the inlet templates (Daily Water Inlets = Manjeera/Borewell, Tanker Delivery) are
# captured on the Water → Inlets screen, so they are deliberately NOT listed under Readings.
GROUPS: dict[str, list[str]] = {
    "Water Readings": [
        "Daily Water Reading",
        "Hourly Water Reading",
    ],
}


def main() -> None:
    # name(lower) -> group label
    want = {name.lower(): grp for grp, names in GROUPS.items() for name in names}
    with admin_session() as db:
        templates = db.execute(select(ReadingTemplate)).scalars().all()
        changed = 0
        for t in templates:
            grp = want.get((t.name or "").lower())
            if grp is None:
                continue
            attrs = dict(t.attrs or {})
            if attrs.get("group") == grp:
                print(f"  ok: {t.name} → {grp} (already)")
                continue
            attrs["group"] = grp
            t.attrs = attrs  # reassign so SQLAlchemy marks the JSONB dirty
            changed += 1
            print(f"  set: {t.name} → {grp}")
        db.commit()
        print(f"done. {changed} template(s) updated.")


if __name__ == "__main__":
    main()
