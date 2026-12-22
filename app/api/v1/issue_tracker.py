"""Issue Tracker (Issue Board) API — a Kanban of community issue items.

Items move across status columns (new → in_progress → job_done → verified) and are
owned by a role (AFM<FM<CRM<MC) at any time. Every change — a
comment, a status move, a reassignment — appends an issue_item_event, giving each
item one clear timeline; the latest update is denormalized onto the item for the card.
Flat permissions: any AFM/FM/CRM/MC can create/move/reassign/comment (anyone can close);
deleting is CRM and above.
"""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select

from app.auth.deps import (
    Principal,
    get_principal,
    require_issue_edit,
    require_issue_manage,
    require_issue_raise,
    require_issue_view,
)
from app.db.session import admin_session, tenant_session
from app.models import IssueItem, IssueItemEvent, Membership, Person
from app.schemas.issue_tracker import (
    STATUSES,
    OWNER_ROLES,
    IssueItemCreate,
    IssueItemDetail,
    IssueItemOut,
    IssueItemUpdate,
    AssignPayload,
    EventOut,
    MovePayload,
    UpdatePayload,
)
from app.schemas.members import MemberOut

# category order for the picker (committee / office bearers first)
_CAT_RANK = {"committee": 0, "management": 1, "staff": 2}

router = APIRouter()


def _actor(db, principal: Principal) -> str:
    if principal.kind == "platform_admin":
        return "App Admin"
    if principal.person_id:
        p = db.get(Person, principal.person_id)
        if p and p.display_name:
            return p.display_name
    return principal.role or "member"


def _validate_status(s: str | None) -> None:
    if s is not None and s not in STATUSES:
        raise HTTPException(status_code=422, detail=f"invalid status '{s}'")


def _validate_owner(r: str | None) -> None:
    if r is not None and r not in OWNER_ROLES:
        raise HTTPException(status_code=422, detail=f"invalid owner_role '{r}'")


def _apply_photos_and_gate(it: IssueItem, new_photos: list[str] | None,
                           *, moving_to: str | None, old_status: str) -> None:
    """Append any new evidence photos, then enforce the Job Done photo rule.

    Moving an item INTO the ``job_done`` column requires at least one photo as
    evidence — either already on the item or supplied with this call.
    """
    if new_photos:
        existing = list(it.photos or [])
        for k in new_photos:
            if k and k not in existing:
                existing.append(k)
        it.photos = existing
    if moving_to == "job_done" and moving_to != old_status and not (it.photos or []):
        raise HTTPException(
            status_code=422,
            detail="A photo is required as evidence to move an issue to Job Done.",
        )


def _get(db, aid: UUID) -> IssueItem:
    it = db.get(IssueItem, aid)
    if it is None:
        raise HTTPException(status_code=404, detail="issue item not found")
    return it


def _item_out(it: IssueItem) -> IssueItemOut:
    return IssueItemOut(
        id=it.id, title=it.title, description=it.description, status=it.status,
        owner_role=it.owner_role, assignee=it.assignee, assignee_person_id=it.assignee_person_id,
        priority=it.priority, due_date=it.due_date, raised_by=it.raised_by,
        display_order=it.display_order, category=(it.attrs or {}).get("category"),
        department=it.department, photos=list(it.photos or []),
        source=(it.attrs or {}).get("source"),
        round_location=(it.attrs or {}).get("round_location"),
        status_since=it.status_since,
        last_update=it.last_update, last_update_by=it.last_update_by,
        last_update_at=it.last_update_at, completed_at=it.completed_at, completed_by=it.completed_by,
        created_at=it.created_at,
    )


def _event_out(e: IssueItemEvent) -> EventOut:
    return EventOut(
        id=e.id, kind=e.kind, note=e.note, status_from=e.status_from, status_to=e.status_to,
        owner_from=e.owner_from, owner_to=e.owner_to, actor=e.actor, created_at=e.created_at,
    )


def _detail(db, it: IssueItem) -> IssueItemDetail:
    events = db.execute(
        select(IssueItemEvent).where(IssueItemEvent.issue_item_id == it.id)
        .order_by(IssueItemEvent.created_at.desc())  # newest first
    ).scalars().all()
    base = _item_out(it)
    return IssueItemDetail(**base.model_dump(), events=[_event_out(e) for e in events])


def _log(db, society_id: UUID, it: IssueItem, actor: str, *, kind: str, note=None,
         status_from=None, status_to=None, owner_from=None, owner_to=None) -> None:
    db.add(IssueItemEvent(
        society_id=society_id, issue_item_id=it.id, kind=kind, note=note,
        status_from=status_from, status_to=status_to, owner_from=owner_from, owner_to=owner_to,
        actor=actor,
    ))
    if note:
        it.last_update = note
        it.last_update_by = actor
        it.last_update_at = datetime.now(timezone.utc)


# ── Board ─────────────────────────────────────────────────────────────────────
@router.get("/societies/{society_id}/issue-assignees", response_model=list[MemberOut],
            dependencies=[Depends(require_issue_view)])
def list_assignees(society_id: UUID) -> list[MemberOut]:
    """People an issue item can be assigned to — the people who actually work issues on the
    ground: all staff (MEP, HK, Security Officer/ASO, STP/Gas/Fire operators, …) plus the
    FM and AFM. Committee office-bearers and CRM are owners, not assignees, so they are
    left out. Gated by issue-view (not the members directory permission) so FM can pick."""
    with admin_session() as db:
        rows = db.execute(
            select(Membership, Person)
            .join(Person, Person.id == Membership.person_id)
            .where(
                Membership.society_id == society_id, Membership.status == "active",
                or_(Membership.tier == "staff", Membership.role.in_(("FM", "AFM"))),
            )
        ).all()
        rows.sort(key=lambda r: (_CAT_RANK.get(r[0].tier, 3), (r[1].display_name or "").lower()))
        return [
            MemberOut(
                id=m.id, person_id=p.id, name=p.display_name, phone=p.phone, email=p.email,
                category=m.tier, role=m.role, department=m.department, agency=m.employer,
                status=m.status, has_pin=m.pin_hash is not None,
                active_from=m.active_from, active_to=m.active_to,
            )
            for m, p in rows
        ]


@router.get("/societies/{society_id}/issue-items", response_model=list[IssueItemOut],
            dependencies=[Depends(require_issue_view)])
def list_items(society_id: UUID, status: str | None = None, owner_role: str | None = None,
               mine: bool = False, inbox: bool = False,
               principal: Principal = Depends(get_principal)) -> list[IssueItemOut]:
    """Board data. `inbox=true` returns this user's pending items — those assigned to them
    personally (their login) that aren't completed — their personal issue inbox."""
    with tenant_session(society_id) as db:
        q = select(IssueItem)
        if status:
            q = q.where(IssueItem.status == status)
        if owner_role:
            q = q.where(IssueItem.owner_role == owner_role)
        if inbox and principal.person_id:
            q = q.where(
                IssueItem.assignee_person_id == principal.person_id,
                IssueItem.status != "verified",
            )
        elif mine and principal.role:
            q = q.where(IssueItem.owner_role == principal.role)
        rows = db.execute(
            q.order_by(IssueItem.display_order, IssueItem.created_at.desc())
        ).scalars()
        return [_item_out(it) for it in rows]


@router.get("/societies/{society_id}/issue-items/{item_id}", response_model=IssueItemDetail,
            dependencies=[Depends(require_issue_view)])
def get_item(society_id: UUID, item_id: UUID) -> IssueItemDetail:
    with tenant_session(society_id) as db:
        return _detail(db, _get(db, item_id))


# ── Create / edit ──────────────────────────────────────────────────────────────
@router.post("/societies/{society_id}/issue-items", response_model=IssueItemDetail, status_code=201,
             dependencies=[Depends(require_issue_raise)])
def create_item(society_id: UUID, payload: IssueItemCreate,
                principal: Principal = Depends(get_principal)) -> IssueItemDetail:
    _validate_status(payload.status)
    _validate_owner(payload.owner_role)
    if payload.status == "job_done" and not (payload.photos or []):
        raise HTTPException(
            status_code=422,
            detail="A photo is required as evidence to create an issue as Job Done.",
        )
    with tenant_session(society_id) as db:
        actor = _actor(db, principal)
        attrs: dict = {}
        if payload.category:
            attrs["category"] = payload.category
        if payload.source:
            attrs["source"] = payload.source          # "round" = raised during a checklist/round
        if payload.round_location:
            attrs["round_location"] = payload.round_location
        if payload.round_submission_id:
            attrs["round_submission_id"] = str(payload.round_submission_id)
        it = IssueItem(
            society_id=society_id, title=payload.title, description=payload.description,
            status=payload.status, owner_role=payload.owner_role, assignee=payload.assignee,
            assignee_person_id=payload.assignee_person_id, priority=payload.priority,
            due_date=payload.due_date, raised_by=actor,
            department=payload.department, photos=list(payload.photos or []),
            status_since=datetime.now(timezone.utc),
            attrs=attrs,
        )
        db.add(it)
        db.flush()
        note = f"Raised by {actor}" + (f" during {payload.round_location} round" if payload.source == "round" and payload.round_location else (" from a checklist round" if payload.source == "round" else ""))
        _log(db, society_id, it, actor, kind="created", note=note,
             status_to=it.status, owner_to=it.owner_role)
        db.flush()
        return _detail(db, it)


@router.patch("/societies/{society_id}/issue-items/{item_id}", response_model=IssueItemDetail,
              dependencies=[Depends(require_issue_edit)])
def edit_item(society_id: UUID, item_id: UUID, payload: IssueItemUpdate) -> IssueItemDetail:
    with tenant_session(society_id) as db:
        it = _get(db, item_id)
        data = payload.model_dump(exclude_unset=True)
        if "category" in data:
            cat = data.pop("category")
            attrs = dict(it.attrs or {})
            if cat:
                attrs["category"] = cat
            else:
                attrs.pop("category", None)
            it.attrs = attrs
        for k, v in data.items():
            setattr(it, k, v)
        db.flush()
        return _detail(db, it)


# ── Move (drag-drop a column) ───────────────────────────────────────────────────
@router.post("/societies/{society_id}/issue-items/{item_id}/move", response_model=IssueItemDetail,
             dependencies=[Depends(require_issue_edit)])
def move_item(society_id: UUID, item_id: UUID, payload: MovePayload,
              principal: Principal = Depends(get_principal)) -> IssueItemDetail:
    _validate_status(payload.status)
    with tenant_session(society_id) as db:
        it = _get(db, item_id)
        actor = _actor(db, principal)
        old_status, old_owner = it.status, it.owner_role
        _apply_photos_and_gate(it, payload.photos, moving_to=payload.status, old_status=old_status)
        if payload.status != old_status:
            it.status = payload.status
            it.status_since = datetime.now(timezone.utc)
            if payload.status == "verified":
                it.completed_at = datetime.now(timezone.utc)
                it.completed_by = actor
            else:
                it.completed_at = None
                it.completed_by = None
            _log(db, society_id, it, actor, kind="status", note=payload.note,
                 status_from=old_status, status_to=it.status,
                 owner_from=old_owner if it.owner_role != old_owner else None,
                 owner_to=it.owner_role if it.owner_role != old_owner else None)
        db.flush()
        return _detail(db, it)


# ── Assign / reassign role ──────────────────────────────────────────────────────
@router.post("/societies/{society_id}/issue-items/{item_id}/assign", response_model=IssueItemDetail,
             dependencies=[Depends(require_issue_edit)])
def assign_item(society_id: UUID, item_id: UUID, payload: AssignPayload,
                principal: Principal = Depends(get_principal)) -> IssueItemDetail:
    _validate_owner(payload.owner_role)
    with tenant_session(society_id) as db:
        it = _get(db, item_id)
        actor = _actor(db, principal)
        old_owner = it.owner_role
        if payload.owner_role and payload.owner_role != old_owner:
            it.owner_role = payload.owner_role
        if payload.assignee is not None:
            it.assignee = payload.assignee
        if payload.assignee_person_id is not None:
            it.assignee_person_id = payload.assignee_person_id
        _log(db, society_id, it, actor, kind="reassign", note=payload.note,
             owner_from=old_owner, owner_to=it.owner_role)
        db.flush()
        return _detail(db, it)


# ── Unified update (the popup composer: comment + optional reassign + status) ────
@router.post("/societies/{society_id}/issue-items/{item_id}/update", response_model=IssueItemDetail,
             dependencies=[Depends(require_issue_edit)])
def post_update(society_id: UUID, item_id: UUID, payload: UpdatePayload,
                principal: Principal = Depends(get_principal)) -> IssueItemDetail:
    _validate_status(payload.status)
    _validate_owner(payload.owner_role)
    if not (payload.note or payload.status or payload.owner_role or payload.assignee is not None):
        raise HTTPException(status_code=422, detail="nothing to post")
    with tenant_session(society_id) as db:
        it = _get(db, item_id)
        actor = _actor(db, principal)
        old_status, old_owner = it.status, it.owner_role
        _apply_photos_and_gate(it, payload.photos, moving_to=payload.status, old_status=old_status)
        if payload.status and payload.status != old_status:
            it.status = payload.status
            it.status_since = datetime.now(timezone.utc)
            if payload.status == "verified":
                it.completed_at, it.completed_by = datetime.now(timezone.utc), actor
            else:
                it.completed_at, it.completed_by = None, None
        if payload.owner_role and payload.owner_role != old_owner:
            it.owner_role = payload.owner_role
        if payload.assignee is not None:
            it.assignee = payload.assignee
        if payload.assignee_person_id is not None:
            it.assignee_person_id = payload.assignee_person_id
        _log(
            db, society_id, it, actor, kind="update", note=payload.note,
            status_from=old_status if it.status != old_status else None,
            status_to=it.status if it.status != old_status else None,
            owner_from=old_owner if it.owner_role != old_owner else None,
            owner_to=it.owner_role if it.owner_role != old_owner else None,
        )
        db.flush()
        return _detail(db, it)


# ── Delete (CRM and above) ──────────────────────────────────────────────────────
@router.delete("/societies/{society_id}/issue-items/{item_id}", status_code=204,
               dependencies=[Depends(require_issue_manage)])
def delete_item(society_id: UUID, item_id: UUID) -> None:
    with tenant_session(society_id) as db:
        db.delete(_get(db, item_id))
