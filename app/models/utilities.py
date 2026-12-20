"""Monthly Utilities Book — persistence.

One ``UtilitiesPeriod`` per society per billing month, with its uploaded source
files, the hand-read meter catalog + readings, the per-flat computed results, and
a frozen snapshot at finalize. Progress is persisted at every step so the FM can
leave and resume, and download an in-progress book any time.
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin

# status lifecycle
DRAFT = "draft"
FM_COMPLETE = "fm_complete"
ACCOUNTANT_COMPLETE = "accountant_complete"
MC_SIGNED = "mc_signed"
LOCKED = "locked"


class UtilitiesPeriod(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A single billing month's utilities book (header + manual scalar inputs + progress)."""

    __tablename__ = "utilities_period"
    __table_args__ = (
        UniqueConstraint("society_id", "period_month", name="uq_utilities_period_month"),
    )

    period_month: Mapped[date] = mapped_column(Date, nullable=False)  # 1st of the billing month
    status: Mapped[str] = mapped_column(String(24), nullable=False, default=DRAFT)
    # scalar manual inputs (water KL/bills, invoices, total units, late fees, recon gap, …)
    inputs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    # per-step completion flags + any wizard bookkeeping
    progress: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    created_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    finalized_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class UtilitiesMeter(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Catalog of hand-read meters (Common / Vendor / Solar) — not on the prepaid export.

    The 561 prepaid meters are classified by code rule at runtime and need no rows here.
    """

    __tablename__ = "utilities_meter"
    __table_args__ = (
        UniqueConstraint("society_id", "code", name="uq_utilities_meter_code"),
    )

    code: Mapped[str] = mapped_column(String(40), nullable=False)       # stable key e.g. common_02
    group: Mapped[str] = mapped_column(String(16), nullable=False)      # common | vendor | solar
    section: Mapped[str | None] = mapped_column(String(40), nullable=True)  # CSP / Club House / …
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    x1000: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class UtilitiesSourceFile(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """An uploaded monthly export (eb | dg | balance | recharge)."""

    __tablename__ = "utilities_source_file"
    __table_args__ = (
        UniqueConstraint("society_id", "period_id", "kind", name="uq_utilities_file_kind"),
    )

    period_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("utilities_period.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    kind: Mapped[str] = mapped_column(String(12), nullable=False)       # eb | dg | balance | recharge
    storage_key: Mapped[str] = mapped_column(String(120), nullable=False)
    original_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    parsed_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    row_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    meter_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    uploaded_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)  # anchors, warnings


class UtilitiesFlatResult(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Per-meter computed result for one period (EB/DG Mthly + Balances + Recharges + Recon)."""

    __tablename__ = "utilities_flat_result"
    __table_args__ = (
        UniqueConstraint("society_id", "period_id", "flat", name="uq_utilities_flat"),
    )

    period_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("utilities_period.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    flat: Mapped[str] = mapped_column(String(40), nullable=False)
    classification: Mapped[str] = mapped_column(String(16), nullable=False)
    eb_units: Mapped[float | None] = mapped_column(Numeric(16, 3), nullable=True)
    dg_units: Mapped[float | None] = mapped_column(Numeric(16, 3), nullable=True)
    opening_balance: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    closing_balance: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    recharge_total: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    recharge_excluded: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    balance_override: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    monthly_consumption: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    charge: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    gap: Mapped[float | None] = mapped_column(Numeric(16, 2), nullable=True)
    recharge_remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    eb_remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    low_eb: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class UtilitiesManualReading(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A hand-read meter's this-month + next-month readings for one period."""

    __tablename__ = "utilities_manual_reading"
    __table_args__ = (
        UniqueConstraint("society_id", "period_id", "meter_code", name="uq_utilities_reading"),
    )

    period_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("utilities_period.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    meter_code: Mapped[str] = mapped_column(String(40), nullable=False)
    group: Mapped[str] = mapped_column(String(16), nullable=False)  # common | vendor | solar
    reading_this: Mapped[float | None] = mapped_column(Numeric(16, 3), nullable=True)
    reading_next: Mapped[float | None] = mapped_column(Numeric(16, 3), nullable=True)
    consumption: Mapped[float | None] = mapped_column(Numeric(16, 3), nullable=True)
    entered_by: Mapped[str | None] = mapped_column(String(80), nullable=True)


class UtilitiesComputed(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Frozen full-book snapshot (subtotals/Overall/Water/Charges/cross-checks) at finalize."""

    __tablename__ = "utilities_computed"
    __table_args__ = (
        UniqueConstraint("society_id", "period_id", name="uq_utilities_computed"),
    )

    period_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("utilities_period.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    computed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
