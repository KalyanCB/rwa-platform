from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.auth.deps import Principal, require_access_manage
from app.core.permissions import (
    ALL_PERMISSIONS,
    COMMITTEE_ROLES,
    DEFAULT_MANAGEMENT,
    DEFAULT_STAFF,
    MANAGEMENT_ROLES,
    PERMISSION_SET,
    RESOURCES,
    STAFF_ROLES,
)
from app.db.session import admin_session
from app.models import Role, RolePermission, Society
from app.schemas.access import ResourceCatalog, RoleOut, RolePermissionsUpdate, RolesResponse

router = APIRouter()

_CAT_RANK = {"committee": 0, "management": 1, "staff": 2}


def _seed_roles(db, society_id: UUID) -> None:
    """Lazily create the standard role catalog for a society on first access."""
    existing = {r.code for r in db.execute(select(Role).where(Role.society_id == society_id)).scalars()}
    groups = [
        (COMMITTEE_ROLES, "committee", True, []),
        (MANAGEMENT_ROLES, "management", False, DEFAULT_MANAGEMENT),
        (STAFF_ROLES, "staff", False, DEFAULT_STAFF),
    ]
    for codes, category, superuser, perms in groups:
        for code in codes:
            if code in existing:
                continue
            r = Role(society_id=society_id, code=code, label=code, category=category,
                     is_superuser=superuser, is_system=True)
            db.add(r)
            db.flush()
            for p in perms:
                db.add(RolePermission(society_id=society_id, role_id=r.id, permission=p))
    db.flush()


def _perm_map(db, society_id: UUID) -> dict:
    out: dict = {}
    for rp in db.execute(select(RolePermission).where(RolePermission.society_id == society_id)).scalars():
        out.setdefault(rp.role_id, []).append(rp.permission)
    return out


@router.get("/societies/{society_id}/roles", response_model=RolesResponse)
def list_roles(society_id: UUID, principal: Principal = Depends(require_access_manage)) -> RolesResponse:
    """The Role Access matrix — the permission catalog + every role with its grants."""
    with admin_session() as db:
        if db.get(Society, society_id) is None:
            raise HTTPException(status_code=404, detail="society not found")
        _seed_roles(db, society_id)
        perms = _perm_map(db, society_id)
        roles = list(db.execute(select(Role).where(Role.society_id == society_id)).scalars())
        roles.sort(key=lambda r: (_CAT_RANK.get(r.category, 3), r.label.lower()))
        return RolesResponse(
            catalog=[ResourceCatalog(code=c, label=lbl, actions=acts) for c, lbl, acts in RESOURCES],
            roles=[
                RoleOut(
                    id=r.id, code=r.code, label=r.label, category=r.category, is_superuser=r.is_superuser,
                    permissions=ALL_PERMISSIONS if r.is_superuser else sorted(perms.get(r.id, [])),
                )
                for r in roles
            ],
        )


@router.put("/societies/{society_id}/roles/{role_id}/permissions", response_model=RoleOut)
def set_role_permissions(
    society_id: UUID, role_id: UUID, payload: RolePermissionsUpdate,
    principal: Principal = Depends(require_access_manage),
) -> RoleOut:
    """MC sets what a Management/Staff role may do, per resource. Committee/superuser roles are
    absolute and not editable here."""
    bad = [p for p in payload.permissions if p not in PERMISSION_SET]
    if bad:
        raise HTTPException(status_code=422, detail=f"unknown permissions: {bad}")
    with admin_session() as db:
        role = db.get(Role, role_id)
        if role is None or role.society_id != society_id:
            raise HTTPException(status_code=404, detail="role not found")
        if role.is_superuser or role.category == "committee":
            raise HTTPException(status_code=409, detail="committee/superuser roles are absolute and not editable")
        db.query(RolePermission).filter(RolePermission.role_id == role_id).delete()
        for p in sorted(set(payload.permissions)):
            db.add(RolePermission(society_id=society_id, role_id=role_id, permission=p))
        db.flush()
        return RoleOut(
            id=role.id, code=role.code, label=role.label, category=role.category,
            is_superuser=role.is_superuser, permissions=sorted(set(payload.permissions)),
        )
