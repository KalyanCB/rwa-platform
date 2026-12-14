from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.assets import AssetOut


# ── AMC contracts ─────────────────────────────────────────────────────────────
class ContractCreate(BaseModel):
    vendor: str
    reference: str | None = None
    coverage: str = "comprehensive"
    ppm_frequency: str | None = None
    start_on: date | None = None
    end_on: date | None = None
    cost: Decimal | None = None
    cost_period: str = "annual"
    status: str = "active"
    notes: str | None = None


class ContractUpdate(BaseModel):
    vendor: str | None = None
    reference: str | None = None
    coverage: str | None = None
    ppm_frequency: str | None = None
    start_on: date | None = None
    end_on: date | None = None
    cost: Decimal | None = None
    cost_period: str | None = None
    status: str | None = None
    notes: str | None = None


class ContractOut(BaseModel):
    id: UUID
    vendor: str
    reference: str | None
    coverage: str
    ppm_frequency: str | None
    start_on: date | None
    end_on: date | None
    cost: Decimal | None
    cost_period: str
    status: str
    notes: str | None
    asset_count: int


class ContractBrief(BaseModel):
    id: UUID
    vendor: str
    reference: str | None
    coverage: str
    status: str
    end_on: date | None


class CoveredAssetOut(BaseModel):
    id: UUID
    name: str | None
    identifier: str | None
    make: str | None
    status: str
    location_id: UUID


class ContractDetail(ContractOut):
    assets: list[CoveredAssetOut]


class CoverageAdd(BaseModel):
    asset_ids: list[UUID]


# ── Service schedules (per asset, per source) ─────────────────────────────────
class ScheduleCreate(BaseModel):
    source: str  # contract | inhouse
    contract_id: UUID | None = None
    frequency: str  # monthly|quarterly|half_yearly|annual|custom
    interval_days: int | None = None
    active: bool = True


class ScheduleUpdate(BaseModel):
    source: str | None = None
    contract_id: UUID | None = None
    frequency: str | None = None
    interval_days: int | None = None
    active: bool | None = None


class ScheduleOut(BaseModel):
    id: UUID
    asset_id: UUID
    source: str
    contract_id: UUID | None
    frequency: str
    interval_days: int | None
    active: bool
    last_serviced_on: date | None   # derived: last matching PPM event
    next_due_on: date | None        # derived: last_serviced_on + cadence


# ── Service events (append-only log) ──────────────────────────────────────────
class ServiceEventCreate(BaseModel):
    event_type: str  # ppm|breakdown|inspection|install|replacement
    performed_by: str = "vendor"  # vendor|inhouse
    contract_id: UUID | None = None
    vendor: str | None = None
    technician: str | None = None
    reported_at: datetime | None = None
    responded_at: datetime | None = None
    restored_at: datetime | None = None
    downtime_min: int | None = None
    severity: str | None = None  # normal|safety|entrapment
    notes: str | None = None
    supersedes: UUID | None = None  # id of the event this one corrects


class ServiceEventOut(BaseModel):
    id: UUID
    asset_id: UUID
    contract_id: UUID | None
    event_type: str
    performed_by: str
    vendor: str | None
    technician: str | None
    reported_at: datetime | None
    responded_at: datetime | None
    restored_at: datetime | None
    downtime_min: int | None
    severity: str | None
    notes: str | None
    superseded_by: UUID | None
    created_at: datetime


# ── Asset detail (stitches asset + AMC + schedules + recent log) ──────────────
class AssetDetail(AssetOut):
    contracts: list[ContractBrief]
    schedules: list[ScheduleOut]
    recent_events: list[ServiceEventOut]
