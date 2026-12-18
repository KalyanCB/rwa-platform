"""MEP Job Cards — a lightweight work log. Any MEP staff (Electrician, Plumber, STP/Gas/Fire
operator, …) opens a card describing what they're doing (free text, e.g. "HelpDesk ticket
123456", "D-1403 leak", "MEP plumbing checklist") with a start time, then closes it when the
job is done. FM/management read the cards to see live workload and time spent. Society-scoped RLS."""
from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class JobCard(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One MEP job card — opened when a staff member starts a task, closed when they finish."""

    __tablename__ = "job_cards"

    # who opened it (snapshot name/role so the card reads even if the membership changes)
    opened_by_membership_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True
    )
    opened_by_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    opened_by_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # what they're doing — free text (ticket no, flat/issue, checklist, …)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    details: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")  # open | closed
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_by_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    close_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
