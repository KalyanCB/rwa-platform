"""Issue Tracker (Issue Board) schemas."""
from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel

STATUSES = ("new", "in_progress", "job_done", "verified")
OWNER_ROLES = ("AFM", "FM", "CRM", "MC")
DEPARTMENTS = ("Fire", "MEP", "Security", "Admin")


class IssueItemCreate(BaseModel):
    title: str
    description: str | None = None
    owner_role: str = "FM"
    assignee: str | None = None
    assignee_person_id: UUID | None = None
    category: str | None = None
    department: str | None = None
    photos: list[str] = []
    priority: str = "med"
    due_date: date | None = None
    status: str = "new"
    # Origin — how the issue was raised. source="round" marks a checklist/round-raised
    # issue (vs manual); round_location + round_submission_id link it back to the round.
    source: str | None = None
    round_location: str | None = None
    round_submission_id: UUID | None = None


class IssueItemUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    priority: str | None = None
    due_date: date | None = None
    category: str | None = None
    department: str | None = None
    photos: list[str] | None = None
    assignee: str | None = None
    assignee_person_id: UUID | None = None


class MovePayload(BaseModel):
    status: str                      # target column
    note: str | None = None
    photos: list[str] = []           # evidence photos to attach with the move (required for job_done)


class AssignPayload(BaseModel):
    owner_role: str | None = None
    assignee: str | None = None
    assignee_person_id: UUID | None = None
    note: str | None = None


class UpdatePayload(BaseModel):
    """The popup composer: a comment plus optional reassign and/or status move — one entry."""
    note: str | None = None
    owner_role: str | None = None
    assignee: str | None = None
    assignee_person_id: UUID | None = None
    status: str | None = None
    photos: list[str] = []           # evidence photos to attach with this update (required for job_done)


class EventOut(BaseModel):
    id: UUID
    kind: str
    note: str | None
    status_from: str | None
    status_to: str | None
    owner_from: str | None
    owner_to: str | None
    actor: str | None
    created_at: datetime


class IssueItemOut(BaseModel):
    id: UUID
    title: str
    description: str | None
    status: str
    owner_role: str
    assignee: str | None
    assignee_person_id: UUID | None
    priority: str
    due_date: date | None
    raised_by: str | None
    display_order: int
    category: str | None
    department: str | None
    photos: list[str] = []
    source: str | None            # "round" = raised during a checklist/round, else manual
    round_location: str | None    # the round's location (tower/floor) when source="round"
    status_since: datetime | None
    last_update: str | None
    last_update_by: str | None
    last_update_at: datetime | None
    completed_at: datetime | None
    completed_by: str | None
    created_at: datetime


class IssueItemDetail(IssueItemOut):
    events: list[EventOut] = []
