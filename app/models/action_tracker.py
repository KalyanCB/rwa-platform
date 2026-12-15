"""Action Tracker — a Kanban board of community action items juggled between roles
(AFM < FM < CRM < MC). An action item moves across status columns (not_started,
in_progress, awaiting_mc_approval, completed) and is owned by a role at any time.
Every change — a comment, a reassignment, a status move — is appended as an
action_item_event, giving each item a single clear timeline. The latest update is
denormalized onto the item so the board card can show it cheaply."""
from datetime import datetime
from uuid import UUID

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class ActionItem(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One tracked action item (a Kanban card)."""

    __tablename__ = "action_items"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # not_started | in_progress | awaiting_mc_approval | completed
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="not_started")
    # who holds it now: AFM | FM | CRM | MC
    owner_role: Mapped[str] = mapped_column(String(16), nullable=False, default="FM")
    assignee: Mapped[str | None] = mapped_column(String(120), nullable=True)      # person name/label
    assignee_person_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    priority: Mapped[str] = mapped_column(String(8), nullable=False, default="med")  # low|med|high
    due_date: Mapped[datetime | None] = mapped_column(Date, nullable=True)
    raised_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)   # order within column
    # when the item last entered its current status — drives the aging (SLA) colour on the card
    status_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # denormalized latest update, for the board card
    last_update: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_update_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    last_update_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class ActionItemEvent(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One entry in an action item's timeline. A single event can carry a comment plus a
    status move and/or a reassignment at once (e.g. 'Material requirement submitted' +
    reassigned FM→CRM), so the thread reads as one coherent series."""

    __tablename__ = "action_item_events"

    action_item_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("action_items.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(24), nullable=False, default="update")  # created|update|status|reassign
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status_from: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status_to: Mapped[str | None] = mapped_column(String(32), nullable=True)
    owner_from: Mapped[str | None] = mapped_column(String(16), nullable=True)
    owner_to: Mapped[str | None] = mapped_column(String(16), nullable=True)
    actor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
