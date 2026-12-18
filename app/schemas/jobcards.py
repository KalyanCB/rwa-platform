"""MEP Job Card schemas — start/close a free-text work log."""
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class JobCardCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)   # what they're doing (free text)
    details: str | None = None


class JobCardClose(BaseModel):
    close_notes: str | None = None


class JobCardOut(BaseModel):
    id: UUID
    title: str
    details: str | None
    status: str
    opened_by_membership_id: UUID | None
    opened_by_name: str | None
    opened_by_role: str | None
    started_at: datetime
    closed_at: datetime | None
    closed_by_name: str | None
    close_notes: str | None
    duration_mins: int | None     # elapsed (open: now − start; closed: close − start)
