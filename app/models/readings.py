"""Dynamic reading system: templates (what to read) → logs (a filled round) → readings
(the append-only events). A template item and a reading each tag exactly one subject —
an asset OR a location. Corrections supersede; nothing is overwritten."""
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin

_ONE_SUBJECT = "num_nonnulls(asset_id, location_id) = 1"  # exactly one of asset/location


class ReadingTemplate(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A dynamic reading form — e.g. 'Daily Water Reading', 'Electrical Panel Round'."""

    __tablename__ = "reading_templates"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    cadence: Mapped[str | None] = mapped_column(String(24), nullable=True)  # daily|2-4h|weekly|adhoc
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ReadingTemplateItem(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One reading point in a template: a subject (asset|location) + metric + unit."""

    __tablename__ = "reading_template_items"
    __table_args__ = (CheckConstraint(_ONE_SUBJECT, name="ck_reading_item_one_subject"),)

    template_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("reading_templates.id", ondelete="CASCADE"), nullable=False
    )
    asset_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=True
    )
    location_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=True
    )
    metric: Mapped[str] = mapped_column(String(40), nullable=False)   # level|reading|voltage|pressure|run_hours…
    unit: Mapped[str] = mapped_column(String(16), nullable=False)     # KL|m3|V|A|bar|%|h|°C…
    label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    min_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)  # range bounds → report flags
    max_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ReadingLog(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A filled-in round against a template — the submission that groups its readings."""

    __tablename__ = "reading_logs"

    template_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("reading_templates.id", ondelete="SET NULL"), nullable=True
    )
    taken_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reader: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="submitted")  # draft|submitted|reviewed
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # the authenticated account that submitted this round — accountability, set from the
    # request principal regardless of the free-text 'reader'/Checked-by field
    submitted_by_person_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    submitted_by: Mapped[str | None] = mapped_column(String(120), nullable=True)      # display name
    submitted_by_login: Mapped[str | None] = mapped_column(String(40), nullable=True)  # login mobile
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class Reading(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One measurement event. Append-only; a correction is a new row that supersedes the old.
    Consumption/flow are DERIVED (deltas between readings), never stored."""

    __tablename__ = "readings"
    __table_args__ = (CheckConstraint(_ONE_SUBJECT, name="ck_reading_one_subject"),)

    log_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("reading_logs.id", ondelete="CASCADE"), nullable=True
    )
    template_item_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("reading_template_items.id", ondelete="SET NULL"), nullable=True
    )
    asset_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=True
    )
    location_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=True
    )
    metric: Mapped[str] = mapped_column(String(40), nullable=False)
    unit: Mapped[str] = mapped_column(String(16), nullable=False)
    value: Mapped[Decimal | None] = mapped_column(Numeric(14, 3), nullable=True)  # null = skipped/NA
    taken_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    source: Mapped[str] = mapped_column(String(12), nullable=False, default="manual")  # manual|sensor
    reader: Mapped[str | None] = mapped_column(String(120), nullable=True)
    superseded_by: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("readings.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
