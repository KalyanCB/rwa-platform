"""Soft Services (housekeeping) checklists: templates → sections → tasks define the
carry-pad checklist; a submission is one filled round, with an entry per task. A
submission is 'live' until an FM/AFM verifies it. Mirrors the readings engine but the
entry is categorical (status / checked / remarks / photos), not a numeric reading."""
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class ChecklistTemplate(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A soft-services checklist form — e.g. 'Common Area HK Round'."""

    __tablename__ = "checklist_templates"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    area: Mapped[str] = mapped_column(String(24), nullable=False, default="common_area")  # common_area|tower
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistSection(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A group of tasks within a template — e.g. Podium, Basement 1, Basement 2."""

    __tablename__ = "checklist_sections"

    template_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistTask(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One checklist line in a section."""

    __tablename__ = "checklist_tasks"

    section_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="CASCADE"), nullable=False
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    requires_photo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistSubmission(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A filled checklist round. Live until an FM/AFM verifies it."""

    __tablename__ = "checklist_submissions"

    template_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_templates.id", ondelete="SET NULL"), nullable=True
    )
    # Where the round was run. Tower round → cluster + sub_cluster (one floor per round);
    # common-area round → cluster/sub_cluster null. location_label is denormalized for reports.
    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True
    )
    # For a common-area round, which spot (= template section) this round covers.
    section_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True
    )
    location_label: Mapped[str | None] = mapped_column(String(160), nullable=True)
    # The IST day this round belongs to — one open round per location per day; also the
    # key the 4:45 PM auto-consolidation uses.
    round_day: Mapped[date | None] = mapped_column(Date, nullable=True)
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    performer: Mapped[str | None] = mapped_column(String(120), nullable=True)
    workers_attended: Mapped[int | None] = mapped_column(Integer, nullable=True)
    time_in: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    time_out: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # open = being filled through the day; live = consolidated/submitted (awaiting verify);
    # verified = FM/AFM signed off. auto_finalized marks a round the 4:45 PM job closed.
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")  # open|live|verified
    auto_finalized: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    verified_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # round-level upload keys
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistEntry(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One task's result within a submission."""

    __tablename__ = "checklist_entries"

    submission_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_submissions.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_tasks.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="not_started")  # not_started|in_progress|completed
    checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # upload keys
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistObservation(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """An FM/AFM inspection observation → a micro-action for an HK supervisor to fix.

    Deliberately SEPARATE from the management Action Tracker (action_items, which runs
    the FM/AFM → CRM → MC chain). This stays inside Soft Services: FM/AFM raise → HK
    fix → FM/AFM verify, scoped to a location."""

    __tablename__ = "checklist_observations"

    # Where it was observed — tower round → cluster + sub_cluster; common-area → section.
    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True
    )
    section_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True
    )
    # Optional link to the round it was raised against.
    submission_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_submissions.id", ondelete="SET NULL"), nullable=True
    )
    location_label: Mapped[str | None] = mapped_column(String(160), nullable=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(12), nullable=False, default="normal")  # low|normal|high
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # upload keys
    raised_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    assigned_to: Mapped[str | None] = mapped_column(String(120), nullable=True)  # HK supervisor name
    # open = to fix; fixed = HK marked done; verified = FM/AFM signed off; cancelled = dropped.
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="open")  # open|fixed|verified|cancelled
    fixed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    fixed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    fix_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    fix_photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    verified_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ChecklistObservationEvent(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One entry in an observation's timeline — a comment (with optional photos) and/or a
    status move (open→fixed→verified). Rendered newest→oldest in the fix-list card popup,
    mirroring the Action Tracker's ActionItemEvent."""

    __tablename__ = "checklist_observation_events"

    observation_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("checklist_observations.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="update")  # created|update|status|reassign
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    photos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # upload keys
    status_from: Mapped[str | None] = mapped_column(String(12), nullable=True)
    status_to: Mapped[str | None] = mapped_column(String(12), nullable=True)
    actor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
