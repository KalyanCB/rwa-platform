from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class PpmServiceLog(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One executed PPM service — a filled checklist against a planned occurrence.

    The 52-week plan is computed (not stored); this table records only what was DONE, keyed to the
    planned occurrence by (asset, year, week, level). Maker-checker: staff submit status='done',
    FM/AFM verify it to status='verified'.
    """

    __tablename__ = "ppm_service_log"
    __table_args__ = (
        UniqueConstraint("society_id", "asset_id", "year", "week", "level", name="uq_ppm_log_occurrence"),
    )

    asset_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False, index=True)
    ppm_class: Mapped[str] = mapped_column(String(40), nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    week: Mapped[int] = mapped_column(Integer, nullable=False)       # 1..52 (the planned occurrence)
    level: Mapped[str] = mapped_column(String(4), nullable=False)    # code: M | Q | H | A
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="done")  # done | verified | rejected

    template_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    items: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)   # [{section, task, ok, value, note}]
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    performed_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    performed_by_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    verified_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verify_note: Mapped[str | None] = mapped_column(Text, nullable=True)
