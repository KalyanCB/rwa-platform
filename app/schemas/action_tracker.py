"""Action Tracker (Action Board) schemas."""
from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel

STATUSES = ("not_started", "in_progress", "awaiting_mc_approval", "completed")
OWNER_ROLES = ("AFM", "FM", "CRM", "MC")


class ActionItemCreate(BaseModel):
    title: str
    description: str | None = None
    owner_role: str = "FM"
    assignee: str | None = None
    assignee_person_id: UUID | None = None
    category: str | None = None
    priority: str = "med"
    due_date: date | None = None
    status: str = "not_started"


class ActionItemUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    priority: str | None = None
    due_date: date | None = None
    category: str | None = None
    assignee: str | None = None
    assignee_person_id: UUID | None = None


class MovePayload(BaseModel):
    status: str                      # target column
    note: str | None = None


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


class ActionItemOut(BaseModel):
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
    status_since: datetime | None
    last_update: str | None
    last_update_by: str | None
    last_update_at: datetime | None
    completed_at: datetime | None
    completed_by: str | None
    created_at: datetime


class ActionItemDetail(ActionItemOut):
    events: list[EventOut] = []
