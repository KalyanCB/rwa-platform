"""Lansum Etania hand-read meter catalog (Common / Vendor / Solar).

These are the meters NOT on the prepaid export — the FM reads them by hand each
month. Derived verbatim from the FM's workbook (labels, sections, the ×1000 panel
rule, display order). Seeding is idempotent (upsert by code).
"""

from __future__ import annotations

from sqlalchemy import select

from app.models import UtilitiesMeter

# label, section, x1000, display_order  (order == the workbook reading row)
COMMON: list[tuple[str, str, bool, int]] = [
    ("A CSP", "CSP", True, 2), ("B CSP", "CSP", True, 3), ("C CSP", "CSP", True, 4),
    ("D CSP", "CSP", True, 5), ("E CSP", "CSP", True, 6), ("F CSP", "CSP", True, 7),
    ("G CSP", "CSP", True, 8), ("CLUB HOUSE", "CSP", True, 9),
    ("STP", "STP", True, 10), ("WTP", "WTP", True, 11),
    ("Fire Panel", "Club House", False, 12), ("Battery charging", "DG", False, 13),
    ("A", "FIRE PUMP PANEL", False, 14), ("B", "FIRE PUMP PANEL", True, 15),
    ("C", "FIRE PUMP PANEL", False, 16), ("D", "FIRE PUMP PANEL", False, 17),
    ("E", "FIRE PUMP PANEL", False, 18), ("F", "FIRE PUMP PANEL", False, 19),
    ("G", "FIRE PUMP PANEL", False, 20),
    ("A", "Exaust fans", False, 21), ("B", "Exaust fans", False, 22),
    ("Tennis cort", "Tennis cort", False, 23),
    ("Ground floor to 7th floor A/C Out door", "Club House", True, 25),
    ("Badmenton court", "Club House", False, 26),
    ("CRM Lights .B1 lift lobby lights,B2 lift lobby lights", "Club House", True, 27),
    ("Security room,CRM AC and CRM Coriddor light ,near clubhouse panel lights", "Club House", False, 28),
    ("Ground floor hall", "Club House", False, 29), ("1st floor hall", "Club House", False, 30),
    ("2nd flor hall", "Club House", False, 31), ("3rd floor Gym-Weight lift side", "Club House", False, 32),
    ("3rd floor thread mill side", "Club House", False, 33),
    ("4rth floor carrom board side", "Club House", False, 34),
    ("4rth floor table tennis side", "Club House", False, 35),
    ("Guest room", "Club House", False, 36), ("6th floor office room", "Club House", True, 37),
    ("Swimming pool", "Club House", False, 38),
]

VENDOR: list[str] = [
    "A Block Laundry", "B Block Laundry", "C Block Laundry", "D Block Laundry",
    "E Block Laundry", "F Block Laundry", "G Block Laundry",
    "Pink blues -Gents", "Pink blues -Ladies", "Club house Rastuarent",
    "E School", "Kiddy Palace", "IRA Pharmacy -F Block", "Airtel Tower",
    "Doctor room(clubhouse 2nd floor)",
]

SOLAR: list[str] = ["C", "D", "E", "F", "G"]


def _rows(society_id) -> list[dict]:
    out: list[dict] = []
    for i, (label, section, x1000, order) in enumerate(COMMON):
        out.append(dict(society_id=society_id, code=f"common_{order:02d}", group="common",
                        section=section, label=label, x1000=x1000, display_order=order))
    for i, label in enumerate(VENDOR, start=1):
        out.append(dict(society_id=society_id, code=f"vendor_{i:02d}", group="vendor",
                        section="Vendor", label=label, x1000=False, display_order=i))
    for i, label in enumerate(SOLAR, start=1):
        out.append(dict(society_id=society_id, code=f"solar_{label.lower()}", group="solar",
                        section="Solar", label=f"Solar {label}", x1000=False, display_order=i))
    return out


def seed_utilities_meters(db, society_id) -> int:
    """Upsert the hand-read meter catalog for a society. Returns rows touched."""
    existing = {
        m.code: m for m in db.execute(
            select(UtilitiesMeter).where(UtilitiesMeter.society_id == society_id)
        ).scalars()
    }
    n = 0
    for row in _rows(society_id):
        m = existing.get(row["code"])
        if m is None:
            db.add(UtilitiesMeter(**row, active=True))
        else:
            m.group, m.section, m.label = row["group"], row["section"], row["label"]
            m.x1000, m.display_order, m.active = row["x1000"], row["display_order"], True
        n += 1
    db.flush()
    return n
