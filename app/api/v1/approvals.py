import datetime as dt
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.auth.deps import Principal, get_principal
from app.db.session import admin_session
from app.models import ChangeRequest, Membership, Person, Society
from app.schemas.approvals import ChangeRequestCreate, ChangeRequestOut, RejectRequest
from app.services import cluster_actions

router = APIRouter()


def _label(db, membership_id) -> str | None:
    m = db.get(Membership, membership_id)
    if m is None:
        return None
    p = db.get(Person, m.person_id)
    return f"{p.display_name} ({m.role})" if p else None


def _out(cr: ChangeRequest) -> ChangeRequestOut:
    return ChangeRequestOut(
        id=cr.id, resource=cr.resource, action=cr.action, target_ref=cr.target_ref, summary=cr.summary,
        before_snapshot=cr.before_snapshot, status=cr.status, actor_label=cr.actor_label,
        approver_label=cr.approver_label, result=cr.result, reason=cr.reason,
        created_at=cr.created_at, decided_at=cr.decided_at,
    )


def _require_committee_or_admin(principal: Principal) -> None:
    if principal.kind == "platform_admin" or principal.tier == "committee":
        return
    raise HTTPException(status_code=403, detail="committee or app-admin only")


@router.post("/societies/{society_id}/change-requests", response_model=ChangeRequestOut, status_code=201)
def propose_change(society_id: UUID, payload: ChangeRequestCreate, principal: Principal = Depends(get_principal)) -> ChangeRequestOut:
    """A committee member proposes a cluster/sub-cluster change → staged for a second approval."""
    if principal.kind != "member" or principal.tier != "committee":
        raise HTTPException(status_code=403, detail="only committee members propose changes")
    if payload.action not in cluster_actions.VALID_ACTIONS:
        raise HTTPException(status_code=422, detail=f"unsupported action: {payload.action}")
    try:
        summary, before, target = cluster_actions.summarize(society_id, payload.action, payload.payload)
    except (ValueError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=f"invalid change: {exc}") from exc
    with admin_session() as db:
        if db.get(Society, society_id) is None:
            raise HTTPException(status_code=404, detail="society not found")
        cr = ChangeRequest(
            society_id=society_id, actor_membership_id=UUID(principal.membership_id),
            actor_label=_label(db, principal.membership_id), resource="clusters", action=payload.action,
            target_ref=target, payload=payload.payload, summary=summary, before_snapshot=before, status="pending",
        )
        db.add(cr)
        db.flush()
        return _out(cr)


@router.get("/societies/{society_id}/change-requests", response_model=list[ChangeRequestOut])
def list_change_requests(society_id: UUID, status: str | None = None, principal: Principal = Depends(get_principal)) -> list[ChangeRequestOut]:
    _require_committee_or_admin(principal)
    with admin_session() as db:
        q = select(ChangeRequest).where(ChangeRequest.society_id == society_id)
        if status:
            q = q.where(ChangeRequest.status == status)
        rows = db.execute(q.order_by(ChangeRequest.created_at.desc())).scalars().all()
        return [_out(cr) for cr in rows]


def _decide(society_id: UUID, cr_id: UUID, principal: Principal, *, approve: bool, reason: str | None) -> ChangeRequestOut:
    _require_committee_or_admin(principal)
    with admin_session() as db:
        cr = db.get(ChangeRequest, cr_id)
        if cr is None or cr.society_id != society_id:
            raise HTTPException(status_code=404, detail="change request not found")
        if cr.status != "pending":
            raise HTTPException(status_code=409, detail=f"already {cr.status}")
        # self-approval forbidden: a committee member cannot decide their own proposal
        if principal.kind == "member" and str(cr.actor_membership_id) == principal.membership_id:
            raise HTTPException(status_code=403, detail="you cannot approve your own change")
        approver_label = "App Admin" if principal.kind == "platform_admin" else _label(db, principal.membership_id)
        approver_mid = None if principal.kind == "platform_admin" else UUID(principal.membership_id)
        cr.approver_membership_id = approver_mid
        cr.approver_label = approver_label
        cr.decided_at = dt.datetime.now(dt.timezone.utc)
        if not approve:
            cr.status = "rejected"
            cr.reason = reason
            db.flush()
            return _out(cr)
        try:
            cr.result = cluster_actions.apply(society_id, cr.action, cr.payload)
            cr.status = "applied"
        except Exception as exc:  # noqa: BLE001 — capture apply failure into the record
            cr.status = "failed"
            cr.reason = str(exc)[:500]
        db.flush()
        return _out(cr)


@router.post("/societies/{society_id}/change-requests/{cr_id}/approve", response_model=ChangeRequestOut)
def approve_change(society_id: UUID, cr_id: UUID, principal: Principal = Depends(get_principal)) -> ChangeRequestOut:
    return _decide(society_id, cr_id, principal, approve=True, reason=None)


@router.post("/societies/{society_id}/change-requests/{cr_id}/reject", response_model=ChangeRequestOut)
def reject_change(society_id: UUID, cr_id: UUID, payload: RejectRequest, principal: Principal = Depends(get_principal)) -> ChangeRequestOut:
    return _decide(society_id, cr_id, principal, approve=False, reason=payload.reason)
