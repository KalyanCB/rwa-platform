"""Seed the HK store with its item registry + opening stock. Idempotent.

Opening quantities are 'HK Material stock details as on 21-12-2026' (the FM's register).
Each item gets an InventoryItem row (department=HK) and, when opening > 0, a single
'opening' ledger row so on_hand matches. Re-running skips items that already exist.

    python scripts/seed_hk_inventory.py ["Society Name"]
"""
import re
import sys
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select

from app.db.session import admin_session, tenant_session
from app.models import InventoryItem, InventoryStockTxn, Society

# (name, opening_qty, unit) — HK Material stock as on 21-12-2026
ITEMS: list[tuple[str, float, str]] = [
    ("WET MOP RODS", 14, "nos"),
    ("WET MOP RIFILS", 20, "nos"),
    ("DUST PANS", 2, "nos"),
    ("DRY MOP ( SET)", 11, "nos"),
    ("MICRO FIBER CLOTHES", 13, "nos"),
    ("CHECK CLOTHES", 11, "nos"),
    ("BIG WIPERS", 19, "nos"),
    ("HARD BROOMS", 13, "nos"),
    ("LEMON GRASS", 8, "ltr"),
    ("GARBAGE COVERS (35*45) Green", 70, "kg"),
    ("GARBAGE COVERS (35*45) Blue", 90, "kg"),
    ("BLACK GARBAGE COVERS (35*45)", 200, "kg"),
    ("URINAL SCREEN ( White)", 10, "nos"),
    ("SPONGE", 3, "nos"),
    ("SOAP OIL", 5, "ltr"),
    ("HAND WASH", 5, "ltr"),
    ("PHYNILE", 7, "ltr"),
    ("COBWEB FLOWERS", 30, "nos"),
    ("GODREJ AIR PACKETS", 27, "nos"),
    ("R1", 4, "ltr"),
    ("R2", 5, "ltr"),
    ("R3", 14, "ltr"),
    ("R4", 10, "ltr"),
    ("R5", 6, "ltr"),
    ("R6", 10, "ltr"),
    ("R7", 10, "ltr"),
    ("R9", 10, "ltr"),
    ("D7", 10, "ltr"),
    ("HAND RUBBER GLOVES", 29, "nos"),
    ("GREEN SCRUBBER", 20, "nos"),
    ("JUMBO DUSTER", 13, "nos"),
    ("SOFT BROOMS", 5, "nos"),
    ("ODONIL ROOM FRESHNERS", 3, "nos"),
    ("FACE MASK", 0, "nos"),
    ("NAPTHALENE BALLS", 1, "packet"),
    ("GARBAGE COVERS 24*36", 0, "nos"),
    ("SMALL SIZE GARBAGE COVERS(GREEN COLOUR)", 9, "packet"),
    ("FLOOR CLOTH", 14, "nos"),
    ("WC BRUSH", 8, "nos"),
    ("Goggles", 8, "nos"),
    ("LONG HAND HARD BRUSH", 10, "nos"),
    ("STEEL SCRUBBER", 13, "nos"),
    ("SPARY GUNS", 13, "nos"),
    ("GLASS CLEANING SQUEZEES", 8, "nos"),
    ("SIGN BOARDS (WORK IN PROGRESS)", 3, "nos"),
    ("DRY MOP REFILLS", 5, "nos"),
    ("WIPERS SMALL", 4, "nos"),
    ("T BRUSH STICKS", 9, "nos"),
    ("WIPERS RODS", 57, "nos"),
    ("DRY MOP RODS", 11, "nos"),
    ("COBWEBS FLOWER STICKS", 6, "nos"),
    ("TELESCOPE RODS", 2, "nos"),
    ("CARPET BRUSH", 5, "nos"),
    ("NYLON SCRUBBER", 4, "nos"),
    ("SCRAPPERS", 3, "nos"),
    ("LAPPAM PATTI", 4, "nos"),
    ("BLEACHING POWDER", 2, "nos"),
]


def _slug(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "_", (name or "").strip().upper()).strip("_")
    return s[:48] or "ITEM"


def main() -> None:
    society_name = sys.argv[1] if len(sys.argv) > 1 else "Lansum Etania"
    with admin_session() as db:
        soc = db.execute(
            select(Society).where(func.lower(Society.name) == society_name.lower())
        ).scalar_one_or_none()
        if soc is None:
            print(f"  skip: no society named {society_name!r}")
            return
        society_id = soc.id

    created = skipped = 0
    with tenant_session(society_id) as db:
        existing = {
            c for (c,) in db.execute(select(InventoryItem.code)).all()
        }
        maxord = db.execute(select(func.coalesce(func.max(InventoryItem.display_order), 0))).scalar() or 0
        for name, qty, unit in ITEMS:
            code = _slug(name)
            if code in existing:
                skipped += 1
                continue
            maxord += 1
            it = InventoryItem(
                society_id=society_id, code=code, name=name, unit=unit,
                department="HK", display_order=maxord, on_hand=Decimal(0),
            )
            db.add(it)
            db.flush()
            if qty:
                it.on_hand = Decimal(str(qty))
                db.add(InventoryStockTxn(
                    society_id=society_id, item_id=it.id, delta=Decimal(str(qty)),
                    kind="opening", balance_after=Decimal(str(qty)),
                    actor="seed", note="Opening stock as on 21-12-2026",
                    at=datetime.now(timezone.utc),
                ))
            existing.add(code)
            created += 1
        db.commit()
    print(f"done. created={created} skipped={skipped} total={len(ITEMS)}")


if __name__ == "__main__":
    main()
