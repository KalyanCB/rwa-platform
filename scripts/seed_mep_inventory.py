"""Seed the MEP store with its item registry + opening stock. Idempotent.

Opening quantities are the Lansum Etania MEP 'Store Materials' master list
(PVC Plumbing / CPVC Plumbing / Electrical). Each item gets an InventoryItem row
(department=MEP, with its category) and, when opening > 0, a single 'opening'
ledger row so on_hand matches. Re-running skips items that already exist.

Code is prefixed with a category tag because some names (e.g. "50 mm Socket",
"40 mm Elbow", "50 mm Pipe") appear in BOTH PVC and CPVC — codes are unique per
society, so the prefix keeps them distinct.

    python scripts/seed_mep_inventory.py ["Society Name"]
"""
import re
import sys
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select

from app.db.session import admin_session, tenant_session
from app.models import InventoryItem, InventoryStockTxn, Society

CAT_PREFIX = {"PVC Plumbing": "PVC", "CPVC Plumbing": "CPVC", "Electrical": "ELE"}

# (category, name, opening_qty, unit) — MEP Store Materials master list
ITEMS: list[tuple[str, str, float, str]] = [
    ("PVC Plumbing", "110 mm Elbow", 15, "nos"),
    ("PVC Plumbing", "110 mm Tee", 6, "nos"),
    ("PVC Plumbing", "75 mm Tee", 10, "nos"),
    ("PVC Plumbing", "63 mm Tee", 50, "nos"),
    ("PVC Plumbing", "75 mm 45° Elbow", 20, "nos"),
    ("PVC Plumbing", "75 mm Elbow", 20, "nos"),
    ("PVC Plumbing", "110 mm Socket", 5, "nos"),
    ("PVC Plumbing", "160 mm Socket", 5, "nos"),
    ("PVC Plumbing", "160 mm Elbow", 3, "nos"),
    ("PVC Plumbing", "160 mm 45° Elbow", 2, "nos"),
    ("PVC Plumbing", "50 mm Elbow", 30, "nos"),
    ("PVC Plumbing", "50 mm Socket", 15, "nos"),
    ("PVC Plumbing", "50 mm 45° Elbow", 5, "nos"),
    ("PVC Plumbing", "50/40 mm Bush", 10, "nos"),
    ("PVC Plumbing", "40 mm Yee", 50, "nos"),
    ("PVC Plumbing", "40 mm Socket", 50, "nos"),
    ("PVC Plumbing", "40 mm Elbow", 50, "nos"),
    ("PVC Plumbing", "40 mm 45° Elbow", 40, "nos"),
    ("PVC Plumbing", "63/50 mm Reducer", 10, "nos"),
    ("PVC Plumbing", "63 mm Elbow", 25, "nos"),
    ("PVC Plumbing", "63 mm Socket", 15, "nos"),
    ("PVC Plumbing", "50/40 mm Reducer", 50, "nos"),
    ("PVC Plumbing", "40 mm Tee", 50, "nos"),
    ("PVC Plumbing", "20 mm Tee", 25, "nos"),
    ("PVC Plumbing", "20/15 mm Reducer", 20, "nos"),
    ("PVC Plumbing", "25 mm Tee", 10, "nos"),
    ("PVC Plumbing", "25/20 mm Bush", 50, "nos"),
    ("PVC Plumbing", "20 mm Socket", 20, "nos"),
    ("PVC Plumbing", "25 mm FTA", 10, "nos"),
    ("PVC Plumbing", "25 mm Socket", 10, "nos"),
    ("PVC Plumbing", "20 mm FTA", 50, "nos"),
    ("PVC Plumbing", "63 mm PVC Valve", 4, "nos"),
    ("PVC Plumbing", "40 mm FTA", 20, "nos"),
    ("PVC Plumbing", "160 mm Saddle", 4, "nos"),
    ("PVC Plumbing", "PVC Solvent", 1, "ltr"),
    ("PVC Plumbing", "160 mm Pipe", 50, "feet"),
    ("PVC Plumbing", "200 mm Pipe", 10, "feet"),
    ("PVC Plumbing", "110 mm Pipe", 15, "feet"),
    ("PVC Plumbing", "50 mm Pipe", 150, "feet"),
    ("PVC Plumbing", "40 mm Pipe", 100, "feet"),
    ("CPVC Plumbing", "50 mm Socket", 15, "nos"),
    ("CPVC Plumbing", "65 mm Union", 1, "nos"),
    ("CPVC Plumbing", "65 mm Elbow", 4, "nos"),
    ("CPVC Plumbing", "65 mm Tee", 3, "nos"),
    ("CPVC Plumbing", "65 mm MTA", 2, "nos"),
    ("CPVC Plumbing", "40 mm Elbow", 5, "nos"),
    ("CPVC Plumbing", "40 mm MTA", 5, "nos"),
    ("CPVC Plumbing", "20 mm 45° Elbow", 5, "nos"),
    ("CPVC Plumbing", "65 mm Pipe", 30, "feet"),
    ("CPVC Plumbing", "50 mm Pipe", 15, "feet"),
    ("CPVC Plumbing", "20 mm Pipe", 40, "feet"),
    ("CPVC Plumbing", "CPVC Solvent", 250, "ml"),
    ("CPVC Plumbing", "Distilled Water", 25, "ltr"),
    ("CPVC Plumbing", "Hexa Frame", 5, "nos"),
    ("CPVC Plumbing", "PVC Tap", 15, "nos"),
    ("Electrical", "Sensor Tube Light", 15, "nos"),
    ("Electrical", "Fountain Lights", 9, "nos"),
    ("Electrical", "Clubhouse Spotlight", 4, "nos"),
    ("Electrical", "Clubhouse Staircase Light", 5, "nos"),
    ("Electrical", "Clubhouse Badminton Court Lights", 4, "nos"),
    ("Electrical", "Corridor Lights", 25, "nos"),
    ("Electrical", "Staircase Lights", 7, "nos"),
    ("Electrical", "LED Bulbs", 60, "nos"),
    ("Electrical", "16 Amp Plug Top", 12, "nos"),
    ("Electrical", "Wipro Small Light", 6, "nos"),
    ("Electrical", "Bollard Lights", 3, "nos"),
    ("Electrical", "4 sq.mm 4-Core Cable", 90, "mtr"),
    ("Electrical", "2.5 sq.mm 4-Core Cable", 90, "mtr"),
    ("Electrical", "Openwell Submersible Pump (2 HP)", 5, "nos"),
    ("Electrical", "Submersible Pump (10 HP)", 1, "nos"),
    ("Electrical", "Ceiling Fan", 1, "nos"),
    ("Electrical", "Exhaust Fan", 3, "nos"),
    ("Electrical", "Wall-Mounted Fan", 3, "nos"),
    ("Electrical", "Rope Light", 10, "nos"),
    ("Electrical", "Single-Phase Energy Meter", 5, "nos"),
    ("Electrical", "20 mm Flexible Pipe", 1, "packet"),
    ("Electrical", "Sensing Cable", 100, "mtr"),
    ("Electrical", "Earthing Powder", 17, "packet"),
    ("Electrical", "Earthing Rod", 4, "nos"),
    ("Electrical", "Hitech Thread Rod (8 m)", 20, "nos"),
    ("Electrical", "Armoured Cable 1.5 sq.mm (3-Core)", 150, "mtr"),
    ("Electrical", "Casing Patti", 6, "nos"),
    ("Electrical", "Fire Hose Box Glass", 4, "nos"),
]


def _slug(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "_", (name or "").strip().upper()).strip("_")
    return s[:48] or "ITEM"


def _subcat(cat: str, name: str) -> str:
    """Finer group within a category, derived deterministically from the material name."""
    n = name.lower()
    if cat == "Electrical":
        if any(k in n for k in ("light", "bulb", "spotlight")):
            return "Lighting"
        if "fan" in n:
            return "Fans"
        if "pump" in n:
            return "Pumps"
        if "cable" in n:
            return "Cables"
        if "earthing" in n:
            return "Earthing"
        if "meter" in n:
            return "Meters"
        if "plug" in n:
            return "Switchgear"
        return "Accessories"
    # PVC / CPVC plumbing
    if "pipe" in n and "flexible" not in n:
        return "Pipes"
    if "elbow" in n:
        return "Elbows"
    if "tee" in n or "yee" in n:
        return "Tees & Yees"
    if "socket" in n or "union" in n:
        return "Sockets & Unions"
    if "reducer" in n or "bush" in n:
        return "Reducers & Bushes"
    if "fta" in n or "mta" in n:
        return "Threaded Adapters"
    if "valve" in n or "tap" in n:
        return "Valves & Taps"
    if any(k in n for k in ("solvent", "distilled water", "hexa", "saddle")):
        return "Consumables & Tools"
    return "Other Fittings"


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

    created = skipped = backfilled = 0
    with tenant_session(society_id) as db:
        by_code = {it.code: it for it in db.execute(select(InventoryItem)).scalars().all()}
        maxord = db.execute(select(func.coalesce(func.max(InventoryItem.display_order), 0))).scalar() or 0
        for cat, name, qty, unit in ITEMS:
            code = _slug(f"{CAT_PREFIX.get(cat, 'MEP')}_{name}")
            sub = _subcat(cat, name)
            if code in by_code:
                # backfill category/subcategory on an already-seeded item
                it = by_code[code]
                if it.category != cat or it.subcategory != sub:
                    it.category, it.subcategory = cat, sub
                    backfilled += 1
                skipped += 1
                continue
            maxord += 1
            it = InventoryItem(
                society_id=society_id, code=code, name=name, unit=unit,
                category=cat, subcategory=sub, department="MEP", display_order=maxord, on_hand=Decimal(0),
            )
            db.add(it)
            db.flush()
            if qty:
                it.on_hand = Decimal(str(qty))
                db.add(InventoryStockTxn(
                    society_id=society_id, item_id=it.id, delta=Decimal(str(qty)),
                    kind="opening", balance_after=Decimal(str(qty)),
                    actor="seed", note="MEP opening stock (Store Materials master list)",
                    at=datetime.now(timezone.utc),
                ))
            by_code[code] = it
            created += 1
        db.commit()
    print(f"done. created={created} backfilled={backfilled} skipped={skipped} total={len(ITEMS)}")


if __name__ == "__main__":
    main()
