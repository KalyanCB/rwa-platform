from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Date, ForeignKey, Numeric, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class Lease(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """The tenancy of a leasable location (Laundry Room, Supermarket, Restaurant…).
    One lease per location; the seed of the lease register (§9.4)."""

    __tablename__ = "leases"

    location_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    lessee: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    rent: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    deposit: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    start_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
