"""Payments & Procurement — a configurable, expandable workflow engine.

A flow is a WorkflowDefinition + ordered WorkflowStages (config, MC-managed). A live
PaymentRequest walks its definition's applicable stages (filtered by amount band), appending
a PaymentRequestEvent per action. The seven Lansum flows are seed data, not code — see
docs/payments_procurement_spec.md.
"""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class WorkflowDefinition(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One procurement/payment flow (e.g. regular_invoice, material, repair, statutory,
    contract_renewal). MC-managed config."""

    __tablename__ = "workflow_definitions"
    __table_args__ = (
        UniqueConstraint("society_id", "code", name="uq_workflow_def_code"),
    )

    code: Mapped[str] = mapped_column(String(40), nullable=False)   # regular_invoice|material|repair|…
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False, default="payment")  # payment|agreement|statutory|other
    petty_cash_threshold: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class WorkflowStage(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One ordered step of a WorkflowDefinition. Runs only when the request amount falls in
    [amount_min, amount_max] (null = unbounded) — that is how petty cash branches."""

    __tablename__ = "workflow_stages"

    workflow_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("workflow_definitions.id", ondelete="CASCADE"), nullable=False
    )
    seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(40), nullable=False, default="")   # FM|AFM|CRM|Accountant|MC|GS|T|P|Vendor|System
    action: Mapped[str] = mapped_column(String(32), nullable=False, default="acknowledge")  # raise|gather_quotes|verify_attendance|approve|prepare_voucher|prepare_cheque|sign|work_order|verify_work|disburse|pay_direct|acknowledge
    signatory_rule: Mapped[str | None] = mapped_column(String(60), nullable=True)      # e.g. ANY2_OF:T,GS,P | ALL:GS
    amount_min: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    amount_max: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    optional: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class PaymentRequest(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A live request moving through a workflow."""

    __tablename__ = "payment_requests"

    workflow_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("workflow_definitions.id", ondelete="SET NULL"), nullable=True
    )
    workflow_code: Mapped[str] = mapped_column(String(40), nullable=False, default="")   # snapshot
    workflow_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")  # snapshot
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    department: Mapped[str | None] = mapped_column(String(40), nullable=True)   # service-contract dept code
    vendor: Mapped[str | None] = mapped_column(String(160), nullable=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    service_contract_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("service_contracts.id", ondelete="SET NULL"), nullable=True
    )
    amc_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("amc_contracts.id", ondelete="SET NULL"), nullable=True
    )
    raised_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")  # open|in_progress|approved|paid|rejected|cancelled|closed
    current_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class PaymentRequestEvent(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Audit trail — one row per stage action on a request."""

    __tablename__ = "payment_request_events"

    request_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("payment_requests.id", ondelete="CASCADE"), nullable=False
    )
    seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    stage_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    action: Mapped[str | None] = mapped_column(String(32), nullable=True)
    actor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    actor_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    decision: Mapped[str] = mapped_column(String(16), nullable=False, default="done")  # done|approved|rejected|signed|paid
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    signatories: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # offices/names that signed
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
