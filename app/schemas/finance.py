"""Payments & Procurement schemas."""
from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


# ── Config ───────────────────────────────────────────────────────────────────
class WorkflowStageOut(BaseModel):
    id: UUID
    seq: int
    code: str
    name: str
    actor_role: str = ""
    action: str = "acknowledge"
    signatory_rule: str | None = None
    amount_min: float | None = None
    amount_max: float | None = None
    optional: bool = False


class WorkflowStageIn(BaseModel):
    code: str = ""
    name: str
    actor_role: str = ""
    action: str = "acknowledge"
    signatory_rule: str | None = None
    amount_min: float | None = None
    amount_max: float | None = None
    optional: bool = False


class WorkflowDefinitionOut(BaseModel):
    id: UUID
    code: str
    name: str
    category: str = "payment"
    petty_cash_threshold: float | None = None
    display_order: int = 0
    active: bool = True
    notes: str | None = None
    stages: list[WorkflowStageOut] = []


class WorkflowDefinitionIn(BaseModel):
    code: str
    name: str
    category: str = "payment"
    petty_cash_threshold: float | None = None
    display_order: int = 0
    active: bool = True
    notes: str | None = None
    stages: list[WorkflowStageIn] | None = None   # when provided, replaces the stage list


# ── Operate ──────────────────────────────────────────────────────────────────
class PaymentEventOut(BaseModel):
    id: UUID
    seq: int
    stage_code: str | None = None
    action: str | None = None
    actor: str | None = None
    actor_role: str | None = None
    decision: str = "done"
    note: str | None = None
    signatories: list[str] = []
    at: datetime


class PaymentRequestOut(BaseModel):
    id: UUID
    workflow_id: UUID | None = None
    workflow_code: str = ""
    workflow_name: str = ""
    title: str
    department: str | None = None
    vendor: str | None = None
    amount: float | None = None
    service_contract_id: UUID | None = None
    amc_id: UUID | None = None
    raised_by: str | None = None
    status: str = "open"
    current_seq: int = 0
    notes: str | None = None
    created_at: datetime
    # derived
    current_stage: WorkflowStageOut | None = None
    stages: list[WorkflowStageOut] = []      # applicable stages for this amount
    events: list[PaymentEventOut] = []
    office_holders: dict[str, str] = {}      # signatory office code → committee member name


class PaymentRequestCreate(BaseModel):
    workflow_code: str
    title: str
    department: str | None = None
    vendor: str | None = None
    amount: float | None = None
    service_contract_id: UUID | None = None
    amc_id: UUID | None = None
    raised_by: str | None = None
    notes: str | None = None


class StageActionIn(BaseModel):
    decision: str = "done"            # done|approved|rejected|signed|paid
    note: str | None = None
    actor: str | None = None
    signatories: list[str] = []       # offices/names for sign stages
