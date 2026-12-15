import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select

from app.auth.deps import Principal, PlatformAdminPrincipal, get_principal, require_platform_admin
from app.core.permissions import ALL_PERMISSIONS
from app.core.security import create_access_token, decode_token, hash_password, verify_password
from app.db.session import admin_session
from app.models import Membership, Person, PlatformAdmin, Role, RolePermission
from app.schemas.auth import (
    AdminLoginRequest, AdminMe, ChangePinRequest, Me, MemberLoginRequest, TokenResponse,
)

router = APIRouter()
_bearer = HTTPBearer(auto_error=True)


@router.post("/admin/login", response_model=TokenResponse)
def admin_login(req: AdminLoginRequest) -> TokenResponse:
    with admin_session() as db:
        admin = db.execute(
            select(PlatformAdmin).where(PlatformAdmin.mobile == req.mobile)
        ).scalar_one_or_none()
        if admin is None or not admin.is_active or not verify_password(req.pin, admin.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid mobile or PIN"
            )
        token = create_access_token(admin.id, {"role": "platform_admin", "mobile": admin.mobile})
    return TokenResponse(access_token=token)


@router.get("/admin/me", response_model=AdminMe)
def admin_me(principal: PlatformAdminPrincipal = Depends(require_platform_admin)) -> AdminMe:
    return AdminMe(id=principal.admin_id, mobile=principal.mobile, display_name=principal.mobile or "")


@router.post("/member/login", response_model=TokenResponse)
def member_login(req: MemberLoginRequest) -> TokenResponse:
    """Committee / management / staff login by mobile (on Person) + PIN (on Membership)."""
    with admin_session() as db:
        person = db.execute(select(Person).where(Person.phone == req.mobile)).scalar_one_or_none()
        if person is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid mobile or PIN")
        q = select(Membership).where(
            Membership.person_id == person.id, Membership.status == "active", Membership.pin_hash.isnot(None)
        )
        if req.society_id is not None:
            q = q.where(Membership.society_id == req.society_id)
        candidates = db.execute(q).scalars().all()
        match = next((m for m in candidates if verify_password(req.pin, m.pin_hash or "")), None)
        if match is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid mobile or PIN")
        token = create_access_token(person.id, {
            "role": "member", "kind": "member", "mid": str(match.id), "sid": str(match.society_id),
            "tier": match.tier, "member_role": match.role, "mobile": person.phone,
        })
    return TokenResponse(access_token=token)


@router.post("/member/change-pin", status_code=204)
def change_member_pin(payload: ChangePinRequest, principal: Principal = Depends(get_principal)) -> None:
    """A logged-in member resets their own login PIN — must supply the current PIN."""
    if principal.kind != "member" or not principal.membership_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="members only")
    if payload.new_pin == payload.current_pin:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="new PIN must differ from the current one")
    import datetime as _dt
    from uuid import UUID as _UUID
    with admin_session() as db:
        m = db.get(Membership, _UUID(str(principal.membership_id)))
        if m is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="membership not found")
        if not verify_password(payload.current_pin, m.pin_hash or ""):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="current PIN is incorrect")
        m.pin_hash = hash_password(payload.new_pin)
        m.pin_set_at = _dt.datetime.now(_dt.timezone.utc)


@router.get("/me", response_model=Me)
def me(credentials: HTTPAuthorizationCredentials = Depends(_bearer)) -> Me:
    """The authenticated principal — works for both the platform admin and members."""
    try:
        claims = decode_token(credentials.credentials)
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid or expired token") from exc
    if claims.get("role") == "platform_admin":
        return Me(kind="platform_admin", name=claims.get("mobile") or "App Admin",
                  mobile=claims.get("mobile"), is_superuser=True, permissions=ALL_PERMISSIONS)
    if claims.get("kind") == "member":
        with admin_session() as db:
            m = db.get(Membership, claims["mid"])
            p = db.get(Person, claims["sub"])
            if m is None or p is None:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="member not found")
            if m.tier == "committee":
                perms = ALL_PERMISSIONS
            else:
                role = db.execute(
                    select(Role).where(Role.society_id == m.society_id, Role.code == (m.role or ""))
                ).scalar_one_or_none()
                perms = (ALL_PERMISSIONS if (role and role.is_superuser)
                         else sorted(rp.permission for rp in db.execute(
                             select(RolePermission).where(RolePermission.role_id == role.id)).scalars())) if role else []
            return Me(
                kind="member", person_id=str(p.id), membership_id=str(m.id), society_id=str(m.society_id),
                name=p.display_name, mobile=p.phone, tier=m.tier, role=m.role,
                is_superuser=(m.tier == "committee"), requires_cluster_approval=(m.tier == "committee"),
                permissions=perms,
            )
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="unrecognized token")
