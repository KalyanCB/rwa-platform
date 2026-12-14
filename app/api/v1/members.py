import datetime as dt
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.auth.deps import require_console
from app.core.security import hash_password
from app.db.session import admin_session
from app.models import Membership, Person, Society
from app.schemas.auth import SetPinRequest
from app.schemas.members import MemberCreate, MemberOut, MemberUpdate

router = APIRouter(dependencies=[Depends(require_console)])

CATEGORIES = {"committee", "management", "staff"}
STATUSES = {"active", "inactive"}
# category order for stable listing (committee first)
_CAT_RANK = {"committee": 0, "management": 1, "staff": 2}


def _member_out(m: Membership, p: Person) -> MemberOut:
    return MemberOut(
        id=m.id, person_id=p.id, name=p.display_name, phone=p.phone, email=p.email,
        category=m.tier, role=m.role, department=m.department, agency=m.employer,
        status=m.status, has_pin=m.pin_hash is not None, active_from=m.active_from, active_to=m.active_to,
    )


def _require_society(db, society_id: UUID) -> None:
    if db.get(Society, society_id) is None:
        raise HTTPException(status_code=404, detail="society not found")


def _validate(category: str | None, status: str | None) -> None:
    if category is not None and category not in CATEGORIES:
        raise HTTPException(status_code=422, detail=f"category must be one of {sorted(CATEGORIES)}")
    if status is not None and status not in STATUSES:
        raise HTTPException(status_code=422, detail=f"status must be one of {sorted(STATUSES)}")


@router.get("/societies/{society_id}/members", response_model=list[MemberOut])
def list_members(society_id: UUID) -> list[MemberOut]:
    """The society's people directory — committee, management and staff."""
    with admin_session() as db:
        _require_society(db, society_id)
        rows = db.execute(
            select(Membership, Person)
            .join(Person, Person.id == Membership.person_id)
            .where(Membership.society_id == society_id)
        ).all()
        rows.sort(key=lambda r: (_CAT_RANK.get(r[0].tier, 3), r[1].display_name.lower()))
        return [_member_out(m, p) for m, p in rows]


@router.post("/societies/{society_id}/members", response_model=MemberOut, status_code=201)
def create_member(society_id: UUID, payload: MemberCreate) -> MemberOut:
    _validate(payload.category, payload.status)
    with admin_session() as db:
        _require_society(db, society_id)
        person = Person(display_name=payload.name.strip(), phone=payload.phone or None, email=payload.email or None)
        db.add(person)
        db.flush()
        m = Membership(
            society_id=society_id, person_id=person.id, tier=payload.category,
            department=payload.department or None, employer=payload.agency, auth_kind="pin",
            role=payload.role or None, status=payload.status, active_from=payload.active_from,
        )
        db.add(m)
        db.flush()
        return _member_out(m, person)


@router.patch("/societies/{society_id}/members/{membership_id}", response_model=MemberOut)
def update_member(society_id: UUID, membership_id: UUID, payload: MemberUpdate) -> MemberOut:
    data = payload.model_dump(exclude_unset=True)
    _validate(data.get("category"), data.get("status"))
    with admin_session() as db:
        m = db.get(Membership, membership_id)
        if m is None or m.society_id != society_id:
            raise HTTPException(status_code=404, detail="member not found")
        p = db.get(Person, m.person_id)
        if "name" in data and data["name"]:
            p.display_name = data["name"].strip()
        if "phone" in data:
            p.phone = data["phone"] or None
        if "email" in data:
            p.email = data["email"] or None
        field_map = {"category": "tier", "agency": "employer"}
        for key in ("category", "role", "department", "agency", "status", "active_from", "active_to"):
            if key in data:
                setattr(m, field_map.get(key, key), data[key])
        db.flush()
        return _member_out(m, p)


@router.put("/societies/{society_id}/members/{membership_id}/pin", status_code=204)
def set_member_pin(society_id: UUID, membership_id: UUID, payload: SetPinRequest) -> None:
    """App Admin sets/resets a member's login PIN (mobile is on the Person record)."""
    with admin_session() as db:
        m = db.get(Membership, membership_id)
        if m is None or m.society_id != society_id:
            raise HTTPException(status_code=404, detail="member not found")
        m.pin_hash = hash_password(payload.pin)
        m.pin_set_at = dt.datetime.now(dt.timezone.utc)


@router.delete("/societies/{society_id}/members/{membership_id}", status_code=204)
def delete_member(society_id: UUID, membership_id: UUID) -> None:
    with admin_session() as db:
        m = db.get(Membership, membership_id)
        if m is None or m.society_id != society_id:
            raise HTTPException(status_code=404, detail="member not found")
        person_id = m.person_id
        db.delete(m)
        db.flush()
        # tidy up the person if they hold no other membership anywhere
        others = db.execute(select(Membership).where(Membership.person_id == person_id)).first()
        if others is None:
            person = db.get(Person, person_id)
            if person is not None:
                db.delete(person)
