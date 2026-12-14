"""AMC contracts, coverage, service schedules and the service-event log.

- AmcContract: a first-class annual-maintenance contract (society-wide, cross-cluster).
- AmcCoverage: contract ↔ asset join — one contract covers many assets (e.g. 20 lifts);
  an independent asset (RO plant) is just a contract with a single coverage row.
- ServiceSchedule: per-asset PPM plan, one row per source (contract | inhouse | both = two rows).
- ServiceEvent: append-only maintenance log (PPM, breakdown, inspection). Corrections
  supersede via superseded_by; never edited in place. Feeds MTBF/uptime/AMC scorecards.
"""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class AmcContract(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """An annual-maintenance contract. Groups one-to-many assets via AmcCoverage."""

    __tablename__ = "amc_contracts"

    vendor: Mapped[str] = mapped_column(String(160), nullable=False)
    reference: Mapped[str | None] = mapped_column(String(80), nullable=True)  # contract number
    coverage: Mapped[str] = mapped_column(String(24), nullable=False, default="comprehensive")
    # comprehensive | non_comprehensive | parts_only | labour_only
    ppm_frequency: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # monthly | quarterly | half_yearly | annual — the CONTRACTED PPM cadence
    start_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    cost_period: Mapped[str] = mapped_column(String(12), nullable=False, default="annual")  # annual|one_time|monthly
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")  # active|expired|terminated
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class AmcCoverage(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A single asset covered by a contract. (contract 1—* asset)."""

    __tablename__ = "amc_coverage"
    __table_args__ = (UniqueConstraint("contract_id", "asset_id", name="uq_amc_coverage_contract_asset"),)

    contract_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("amc_contracts.id", ondelete="CASCADE"), nullable=False
    )
    asset_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False
    )


class ServiceSchedule(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A PPM plan for an asset. One row per source; 'both' = a contract row + an inhouse row.
    next-due is DERIVED (last matching ServiceEvent + frequency), never stored."""

    __tablename__ = "service_schedules"

    asset_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False
    )
    source: Mapped[str] = mapped_column(String(12), nullable=False)  # contract | inhouse
    contract_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("amc_contracts.id", ondelete="SET NULL"), nullable=True
    )
    frequency: Mapped[str] = mapped_column(String(16), nullable=False)  # monthly|quarterly|half_yearly|annual|custom
    interval_days: Mapped[int | None] = mapped_column(Integer, nullable=True)  # for custom
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ServiceEvent(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Append-only maintenance log entry for an asset. Corrections supersede (superseded_by),
    never edit in place. Timestamps: reported → responded (on-site) → restored."""

    __tablename__ = "service_events"

    asset_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("amc_contracts.id", ondelete="SET NULL"), nullable=True
    )
    event_type: Mapped[str] = mapped_column(String(16), nullable=False)  # ppm|breakdown|inspection|install|replacement
    performed_by: Mapped[str] = mapped_column(String(12), nullable=False, default="vendor")  # vendor|inhouse
    vendor: Mapped[str | None] = mapped_column(String(160), nullable=True)
    technician: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    restored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    downtime_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    severity: Mapped[str | None] = mapped_column(String(16), nullable=True)  # normal|safety|entrapment
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    superseded_by: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("service_events.id", ondelete="SET NULL"), nullable=True
    )
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
