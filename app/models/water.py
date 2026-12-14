"""Water topology — tanks. A tank is a location(type=tank) + a tank_detail (1:1),
mirroring unit = location + unit_detail. Stock is NOT stored here — it's derived from
the readings event stream (built later); this table holds the static/config side."""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class TankDetail(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    __tablename__ = "tank_detail"

    location_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    service: Mapped[str] = mapped_column(String(16), nullable=False)  # raw|treated|municipal|emergency|flushing|fire
    capacity_kl: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    level_unit: Mapped[str] = mapped_column(String(8), nullable=False, default="cm")  # cm|m|%
    # calibration: level → volume. none = readings are raw levels until a chart/depth is added.
    calibration_type: Mapped[str] = mapped_column(String(8), nullable=False, default="none")  # none|linear|chart
    full_level: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)  # linear: level at capacity
    calibration_points: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # chart: [{level,volume}]
    # what may fill this tank: board|borewell|tanker|wtp|e1pump
    fill_sources: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    min_reserve_kl: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)  # fire/emergency floor
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class WaterConsumptionDaily(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A frozen daily water balance. One row per (society, water-day D): the day runs
    D 06:30 -> D+1 06:30 IST. consumption = opening + inflow - closing over the
    in-scope tanks (municipal+raw+treated+fire+emergency). Recomputable/upsertable."""

    __tablename__ = "water_consumption_daily"
    __table_args__ = (UniqueConstraint("society_id", "day", name="uq_water_consumption_society_day"),)

    day: Mapped[date] = mapped_column(Date, nullable=False)
    t0: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    t1: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    opening_kl: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)
    closing_kl: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)
    inflow_manjeera: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    inflow_borewell: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    inflow_tanker: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    inflow_total: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    consumption_kl: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)
    opening_complete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    closing_complete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=datetime.utcnow)
    detail: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class WaterConsumptionRollup(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Weekly/monthly average-daily-consumption, calibrated from the daily rows when a
    day is closed. One row per (society, grain, period_start)."""

    __tablename__ = "water_consumption_rollup"
    __table_args__ = (UniqueConstraint("society_id", "grain", "period_start", name="uq_water_rollup_society_grain_start"),)

    grain: Mapped[str] = mapped_column(String(8), nullable=False)       # week | month
    period_start: Mapped[date] = mapped_column(Date, nullable=False)    # Monday or 1st
    avg_daily_kl: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)
    total_kl: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    recv_manjeera: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    recv_borewell: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    recv_tanker: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False, default=0)
    days_counted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    days_in_period: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=datetime.utcnow)
