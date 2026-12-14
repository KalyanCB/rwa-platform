from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class LocationType(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Catalog of what a location can be (unit, common_area, electrical_shaft, lobby, …)."""

    __tablename__ = "location_types"
    __table_args__ = (UniqueConstraint("society_id", "code", name="uq_location_type_society_code"),)

    code: Mapped[str] = mapped_column(String(40), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(24), nullable=False)  # unit|common_area|service_shaft|amenity
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    default_per_floor: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Location(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A node in the single spatial tree. Units, common areas, shafts, amenities —
    and later pump rooms, tanks, zones — are all locations."""

    __tablename__ = "locations"
    __table_args__ = (UniqueConstraint("society_id", "code", name="uq_location_society_code"),)

    type_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("location_types.id", ondelete="RESTRICT"), nullable=False
    )
    parent_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=True, index=True
    )
    cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True, index=True
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="CASCADE"), nullable=True, index=True
    )
    code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    area_sqft: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    position_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class UnitDetail(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """1:1 extension of a location(type=unit) — its billing/physical specifics."""

    __tablename__ = "unit_detail"

    location_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    facing: Mapped[str | None] = mapped_column(String(4), nullable=True)
    unit_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    category: Mapped[str] = mapped_column(String(16), nullable=False, default="living")
    occupancy: Mapped[str] = mapped_column(String(16), nullable=False, default="vacant")
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
