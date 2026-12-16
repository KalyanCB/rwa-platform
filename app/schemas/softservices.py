"""Soft Services (housekeeping) checklist schemas."""
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


# ── Template / sections / tasks (the form definition) ───────────────────────────
class TaskCreate(BaseModel):
    text: str
    requires_photo: bool = False
    display_order: int = 0
    attrs: dict = {}


class TaskUpdate(BaseModel):
    text: str | None = None
    requires_photo: bool | None = None
    active: bool | None = None
    display_order: int | None = None
    attrs: dict | None = None


class TaskOut(BaseModel):
    id: UUID
    section_id: UUID
    text: str
    requires_photo: bool
    active: bool
    display_order: int
    attrs: dict


class SectionCreate(BaseModel):
    name: str
    display_order: int = 0
    tasks: list[TaskCreate] = []
    attrs: dict = {}


class SectionUpdate(BaseModel):
    name: str | None = None
    display_order: int | None = None
    attrs: dict | None = None


class SectionOut(BaseModel):
    id: UUID
    template_id: UUID
    name: str
    display_order: int
    tasks: list[TaskOut] = []
    attrs: dict


class TemplateCreate(BaseModel):
    name: str
    area: str = "common_area"
    description: str | None = None
    active: bool = True
    display_order: int = 0
    attrs: dict = {}


class TemplateUpdate(BaseModel):
    name: str | None = None
    area: str | None = None
    description: str | None = None
    active: bool | None = None
    display_order: int | None = None
    attrs: dict | None = None


class TemplateOut(BaseModel):
    id: UUID
    name: str
    area: str
    description: str | None
    active: bool
    display_order: int
    section_count: int = 0
    task_count: int = 0
    attrs: dict


class TemplateDetail(TemplateOut):
    sections: list[SectionOut] = []


# ── Submissions / entries (a filled round) ──────────────────────────────────────
class EntryIn(BaseModel):
    task_id: UUID
    status: str = "not_started"      # not_started|in_progress|completed
    checked: bool = False
    remarks: str | None = None
    photos: list[str] = []           # upload keys


class SubmissionCreate(BaseModel):
    performed_at: datetime
    performer: str | None = None
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    location_label: str | None = None
    workers_attended: int | None = None
    time_in: datetime | None = None
    time_out: datetime | None = None
    notes: str | None = None
    photos: list[str] = []            # round-level upload keys
    entries: list[EntryIn] = []


class EntryOut(BaseModel):
    id: UUID
    task_id: UUID | None
    task_text: str | None = None
    section_name: str | None = None
    status: str
    checked: bool
    remarks: str | None
    photos: list[str]
    attrs: dict


class SubmissionOut(BaseModel):
    id: UUID
    template_id: UUID | None
    template_name: str | None = None
    cluster_id: UUID | None = None
    sub_cluster_id: UUID | None = None
    location_label: str | None = None
    performed_at: datetime
    performer: str | None
    workers_attended: int | None = None
    time_in: datetime | None = None
    time_out: datetime | None = None
    status: str                      # live|verified
    verified_by: str | None
    verified_at: datetime | None
    notes: str | None
    photos: list[str] = []
    entry_count: int = 0
    completed_count: int = 0


class SubmissionDetail(SubmissionOut):
    entries: list[EntryOut] = []


class VerifyIn(BaseModel):
    verified_by: str | None = None


# ── Location options for the round picker (towers → floors) ──────────────────────
class FloorOption(BaseModel):
    sub_cluster_id: UUID
    name: str
    level_index: int


class TowerOption(BaseModel):
    cluster_id: UUID
    code: str
    name: str
    floors: list[FloorOption] = []
