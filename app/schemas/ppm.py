"""PPM scope + classification schemas."""
from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class PpmClassRow(BaseModel):
    key: str
    label: str
    system: str
    levels: list[str]
    responsibility: str
    statutory: bool
    tagged: int           # assets already carrying this ppm_class
    suggested: int        # untagged assets the classifier would put here


class PpmScopeOut(BaseModel):
    total_assets: int
    tagged: int           # assets with any ppm_class set
    suggested: int        # untagged assets with a suggestion
    out_of_scope: int     # untagged with no suggestion (lights/furniture/meters)
    classes: list[PpmClassRow]


class PpmAssetRow(BaseModel):
    id: UUID
    name: str | None
    identifier: str | None
    location: str | None
    discipline: str | None
    ppm_class: str | None         # current
    suggested: str | None         # classifier's suggestion


class AutoClassifyResult(BaseModel):
    applied: int                  # assets newly tagged


class SetPpmClass(BaseModel):
    ppm_class: str | None         # null clears (removes from PPM scope)


class PpmChecklistSection(BaseModel):
    name: str
    tasks: list[str]


class PpmChecklistOut(BaseModel):
    ppm_class: str
    template_id: UUID | None      # the ChecklistTemplate backing it (editable in the form builder)
    name: str
    cadence: str
    is_default: bool              # true = the shared generic PM (no class-specific one yet)
    sections: list[PpmChecklistSection]


class PpmCalRow(BaseModel):
    asset_id: UUID
    name: str
    identifier: str | None
    location: str | None
    class_key: str
    class_label: str
    system: str
    statutory: bool
    cells: dict[int, str]         # week (1..52) -> level code W/M/Q/H/A
    done: dict[int, str] = {}     # week -> 'done' | 'verified' (overlay from the service log)


# ── Execution loop: due → fill → log → verify ───────────────────────────────────
class PpmItem(BaseModel):
    section: str
    task: str
    ok: bool = True
    value: str | None = None
    note: str | None = None


class PpmDueItem(BaseModel):
    asset_id: UUID
    name: str
    identifier: str | None
    location: str | None
    class_key: str
    class_label: str
    level: str                    # code M/Q/H/A
    level_label: str
    week: int
    status: str                   # due | overdue | done | verified
    log_id: UUID | None = None


class PpmDueOut(BaseModel):
    year: int
    week: int                     # current week
    due: list[PpmDueItem]         # this week, not yet done
    overdue: list[PpmDueItem]     # past weeks, not yet done
    pending_verify: int           # submitted, awaiting FM verification


class PpmCompleteIn(BaseModel):
    asset_id: UUID
    year: int
    week: int
    level: str
    items: list[PpmItem] = []
    notes: str | None = None


class PpmVerifyIn(BaseModel):
    approve: bool = True
    note: str | None = None


class PpmLogRow(BaseModel):
    id: UUID
    asset_id: UUID
    asset_name: str
    class_key: str
    class_label: str
    year: int
    week: int
    level: str
    level_label: str
    status: str
    notes: str | None
    items: list[PpmItem]
    performed_by: str | None
    performed_by_role: str | None
    performed_at: datetime
    verified_by: str | None
    verified_at: datetime | None
    verify_note: str | None


class PpmCalendarOut(BaseModel):
    year: int
    weeks: int
    service_total: int            # total planned services across the year
    statutory_assets: int
    weekly_load: list[int]        # services per week (len 52) — the smoothing/workload bar
    rows: list[PpmCalRow]
