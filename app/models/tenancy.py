from datetime import date, datetime, time
from uuid import UUID

from sqlalchemy import Date, DateTime, ForeignKey, String, Time, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class Society(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """The tenant root. Every tenant-scoped table references this via society_id."""

    __tablename__ = "societies"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # Per-tenant subdomain key (e.g. "le" → le.bms.sribruhan.org → Lansum Etania).
    slug: Mapped[str | None] = mapped_column(String(60), nullable=True, unique=True)
    city: Mapped[str | None] = mapped_column(String(120), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="Asia/Kolkata")
    # Operational-day boundary (P-2); default 06:00, configurable per society.
    day_boundary: Mapped[time] = mapped_column(Time, nullable=False, default=time(6, 0))
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")


class Person(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Cross-society identity (C10). Deliberately NOT society-scoped — a person
    (e.g. agency staff) may hold memberships in several societies. Visibility into
    a society is gated by an active membership + RLS, not by this table."""

    __tablename__ = "persons"

    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True, unique=True)
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)


class Membership(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """(person, society, tier, department, employer) — the unit of access (§4)."""

    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("person_id", "society_id", "department", name="uq_membership_person_society_dept"),
    )

    person_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("persons.id", ondelete="CASCADE"), nullable=False
    )
    # governance | management | supervisor | field
    tier: Mapped[str] = mapped_column(String(32), nullable=False)
    # mep | hk | garden | security | stp | fire | admin | ...
    department: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # association | facilities_agency | security_agency | garden_agency
    employer: Mapped[str] = mapped_column(String(32), nullable=False)
    # password | otp | pin
    auth_kind: Mapped[str] = mapped_column(String(16), nullable=False, default="pin")
    # human designation within the tier: President / FM / Housekeeping …
    role: Mapped[str | None] = mapped_column(String(60), nullable=True)
    role_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("roles.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")  # active | inactive
    pin_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)  # bcrypt PIN for member login
    pin_set_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    active_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    active_to: Mapped[date | None] = mapped_column(Date, nullable=True)
