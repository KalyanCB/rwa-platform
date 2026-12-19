"""Lifts — live status board (28 lifts) + breakdown (down) event log."""
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class LiftDownEvent(BaseModel):
    id: UUID
    lift_id: UUID | None
    lift_name: str
    kind: str                     # passenger | service
    down_from: datetime | None
    down_to: datetime | None      # null = still down
    minutes: float | None
    reason: str | None
    ongoing: bool
    reader: str | None


class LiftStatusRow(BaseModel):
    asset_id: UUID
    name: str
    position: str | None          # e.g. "E-P1" / "G Block"
    kind: str                     # passenger | service
    status: str                   # working | down
    down_since: datetime | None
    down_until: datetime | None
    reason: str | None


class LiftCounts(BaseModel):
    total: int
    working: int
    down: int


class LiftsStatusOut(BaseModel):
    as_of: datetime
    template_id: UUID | None
    passenger: LiftCounts
    service: LiftCounts
    lifts: list[LiftStatusRow]
    active: list[LiftDownEvent]       # currently-down events
    recent: list[LiftDownEvent]       # recent history (closed + open)
