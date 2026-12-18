"""PPM scope + classification schemas."""
from __future__ import annotations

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


class PpmCalendarOut(BaseModel):
    year: int
    weeks: int
    service_total: int            # total planned services across the year
    statutory_assets: int
    weekly_load: list[int]        # services per week (len 52) — the smoothing/workload bar
    rows: list[PpmCalRow]
