"""MEP Job Cards — a start/close work log.

Any MEP staff opens a job card describing what they're doing (free text: a HelpDesk ticket, a
flat issue, a checklist, …) with a start time, then closes it when done. FM/management read the
cards to see live workload and time spent. Society-scoped RLS; same auth population as the MEP
checklists (require_softservice_fill to open/close, require_softservice_view to read)."""
from __future__ import annotations

from datetime import datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select

from app.auth.deps import Principal, require_softservice_fill, require_softservice_view
from app.db.session import tenant_session
from app.models import JobCard
from app.models.tenancy import Membership, Person
from app.schemas.jobcards import JobCardClose, JobCardCreate, JobCardOut

router = APIRouter()
_IST = ZoneInfo("Asia/Kolkata")


def _member_name(db, membership_id) -> str | None:
    if membership_id is None:
        return None
    return db.scalar(
        select(Person.display_name).join(Membership, Membership.person_id == Person.id)
        .where(Membership.id == membership_id)
    )


def _photos(jc: JobCard, key: str) -> list[str]:
    v = (jc.attrs or {}).get(key)
    return [str(x) for x in v] if isinstance(v, list) else []


def _out(jc: JobCard) -> JobCardOut:
    end = jc.closed_at or datetime.now(_IST)
    dur = None
    if jc.started_at is not None:
        dur = max(0, int((end - jc.started_at).total_seconds() // 60))
    return JobCardOut(
        id=jc.id, title=jc.title, details=jc.details, status=jc.status,
        opened_by_membership_id=jc.opened_by_membership_id, opened_by_name=jc.opened_by_name,
        opened_by_role=jc.opened_by_role, started_at=jc.started_at, closed_at=jc.closed_at,
        closed_by_name=jc.closed_by_name, close_notes=jc.close_notes,
        open_photos=_photos(jc, "open_photos"), close_photos=_photos(jc, "close_photos"),
        duration_mins=dur,
    )


@router.post("/societies/{society_id}/mep/job-cards", response_model=JobCardOut, status_code=201)
def open_job_card(
    society_id: UUID, payload: JobCardCreate,
    principal: Principal = Depends(require_softservice_fill),
) -> JobCardOut:
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Say what you're starting (a title is required)")
    with tenant_session(society_id) as db:
        name = _member_name(db, principal.membership_id) or (principal.role or "Staff")
        jc = JobCard(
            society_id=society_id, opened_by_membership_id=principal.membership_id,
            opened_by_name=name, opened_by_role=principal.role,
            title=title, details=(payload.details or None), status="open",
            started_at=datetime.now(_IST),
            attrs={"open_photos": [str(k) for k in (payload.open_photos or [])]},
        )
        db.add(jc)
        db.flush()
        return _out(jc)


@router.get("/societies/{society_id}/mep/job-cards", response_model=list[JobCardOut],
            dependencies=[Depends(require_softservice_view)])
def list_job_cards(
    society_id: UUID,
    mine_membership_id: UUID | None = Query(None, description="filter to one person's cards"),
    status: str | None = Query(None, description="open | closed | (all)"),
    limit: int = 100,
) -> list[JobCardOut]:
    with tenant_session(society_id) as db:
        q = select(JobCard).where(JobCard.society_id == society_id)
        if mine_membership_id is not None:
            q = q.where(JobCard.opened_by_membership_id == mine_membership_id)
        if status in ("open", "closed"):
            q = q.where(JobCard.status == status)
        # open cards first (oldest-open = longest-running on top), then most-recent closed.
        rows = db.execute(q.limit(limit)).scalars().all()
        # open cards first (oldest-started = longest-running on top), then most-recently-closed.
        rows.sort(key=lambda r: (
            r.status != "open",
            r.started_at.timestamp() if r.status == "open" else -(r.closed_at or r.started_at).timestamp(),
        ))
        return [_out(r) for r in rows]


@router.post("/societies/{society_id}/mep/job-cards/{card_id}/close", response_model=JobCardOut)
def close_job_card(
    society_id: UUID, card_id: UUID, payload: JobCardClose,
    principal: Principal = Depends(require_softservice_fill),
) -> JobCardOut:
    with tenant_session(society_id) as db:
        jc = db.get(JobCard, card_id)
        if jc is None or jc.society_id != society_id:
            raise HTTPException(status_code=404, detail="job card not found")
        if jc.status == "closed":
            return _out(jc)
        jc.status = "closed"
        jc.closed_at = datetime.now(_IST)
        jc.closed_by_name = _member_name(db, principal.membership_id) or (principal.role or "Staff")
        if payload.close_notes:
            jc.close_notes = payload.close_notes.strip()
        jc.attrs = {**(jc.attrs or {}), "close_photos": [str(k) for k in (payload.close_photos or [])]}
        db.flush()
        return _out(jc)
