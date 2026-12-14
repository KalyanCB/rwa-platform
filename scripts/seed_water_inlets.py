"""Seed the three metered water inlets on the readings engine. Idempotent.

Inlets = reading templates tagged `attrs.kind = "inlet"`:
  • "Daily Water Inlets"  (daily)  → Manjeera meter + Borewell meter
  • "Tanker Delivery"     (adhoc)  → Tanker meter (+ supplier list), many/day
Each item is a cumulative meter (metric=reading, unit=KL); the capture records the
END reading, start carries from the previous reading, volume = end - start.
"""
from sqlalchemy import select

from app.db.session import admin_session
from app.models import (
    Asset, AssetType, Location, ReadingTemplate, ReadingTemplateItem, Role, RolePermission, Society,
)

# roles that record / review water inlets → ensure they can open the Water screen
WATER_VIEW_ROLES = ["FM", "AFM", "MEP"]

# identifier, display name — meters placed in the Pump Room equipment location (same as Tanker Meter)
NEW_METERS = [
    ("MTR-MANJ", "Manjeera Meter"),
    ("MTR-BORE", "Borewell Meter"),
]
PUMP_ROOM_LOC = "B2-1-EQUIP"  # where MTR-TNK already lives

SUPPLIERS = ["AquaPure Water", "City Water Tankers", "Sri Sai Water Suppliers"]


def _get_asset_by_identifier(db, sid, ident):
    return db.scalar(select(Asset).where(Asset.society_id == sid, Asset.identifier == ident))


def _ensure_item(db, sid, template_id, asset_id, label, source_type, order):
    existing = db.scalar(
        select(ReadingTemplateItem).where(
            ReadingTemplateItem.template_id == template_id, ReadingTemplateItem.asset_id == asset_id
        )
    )
    if existing:
        return False
    db.add(ReadingTemplateItem(
        society_id=sid, template_id=template_id, asset_id=asset_id,
        metric="reading", unit="KL", label=label, required=True,
        display_order=order, attrs={"source_type": source_type},
    ))
    return True


def _ensure_template(db, sid, name, cadence, attrs):
    t = db.scalar(select(ReadingTemplate).where(ReadingTemplate.society_id == sid, ReadingTemplate.name == name))
    if t:
        # keep the inlet marker + merge suppliers if missing
        merged = dict(t.attrs or {})
        for k, v in attrs.items():
            merged.setdefault(k, v)
        t.attrs = merged
        return t, False
    t = ReadingTemplate(society_id=sid, name=name, cadence=cadence, active=True, attrs=attrs)
    db.add(t)
    db.flush()
    return t, True


def main() -> None:
    with admin_session() as db:
        sid = db.scalar(select(Society.id).where(Society.name == "Lansum Etania"))
        plumbing = db.scalar(select(AssetType).where(AssetType.society_id == sid, AssetType.code == "plumbing"))
        pump_room = db.scalar(select(Location).where(Location.society_id == sid, Location.code == PUMP_ROOM_LOC))

        # 1. meter assets (Tanker Meter already exists as MTR-TNK)
        meters = {}
        made_m = []
        for ident, name in NEW_METERS:
            a = _get_asset_by_identifier(db, sid, ident)
            if a is None:
                a = Asset(society_id=sid, location_id=pump_room.id, type_id=plumbing.id,
                          name=name, identifier=ident, significance="high")
                db.add(a)
                db.flush()
                made_m.append(ident)
            meters[ident] = a
        tanker = _get_asset_by_identifier(db, sid, "MTR-TNK")

        # 2. Daily Water Inlets template (Manjeera + Borewell)
        daily, d_new = _ensure_template(db, sid, "Daily Water Inlets", "daily", {"kind": "inlet"})
        n = 0
        n += _ensure_item(db, sid, daily.id, meters["MTR-MANJ"].id, "Manjeera Meter", "manjeera", 0)
        n += _ensure_item(db, sid, daily.id, meters["MTR-BORE"].id, "Borewell Meter", "borewell", 1)

        # 3. Tanker Delivery template (Tanker meter + supplier list)
        suppliers = [{"id": f"seed-{i}", "name": s, "active": True} for i, s in enumerate(SUPPLIERS)]
        tanker_t, t_new = _ensure_template(db, sid, "Tanker Delivery", "adhoc",
                                           {"kind": "inlet", "suppliers": suppliers})
        n += _ensure_item(db, sid, tanker_t.id, tanker.id, "Tanker Meter", "tanker", 0)

        # 4. RBAC — ensure water-capable roles can view the Water screen
        granted = []
        for code in WATER_VIEW_ROLES:
            role = db.scalar(select(Role).where(Role.society_id == sid, Role.code == code))
            if role is None or role.is_superuser:
                continue
            has = db.scalar(select(RolePermission).where(
                RolePermission.role_id == role.id, RolePermission.permission == "water:view"))
            if has is None:
                db.add(RolePermission(society_id=sid, role_id=role.id, permission="water:view"))
                granted.append(code)

        db.flush()
        print(f"meters created: {made_m or 'none (exist)'}")
        print(f"water:view granted to: {granted or 'none (already had it)'}")
        print(f"Daily Water Inlets: {'created' if d_new else 'exists'}")
        print(f"Tanker Delivery: {'created' if t_new else 'exists'} (suppliers: {len(suppliers)})")
        print(f"items added: {n}")


if __name__ == "__main__":
    main()
