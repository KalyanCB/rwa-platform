from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Date, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class AssetType(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One broadened catalog of asset kinds (meters, furniture, equipment, …)."""

    __tablename__ = "asset_types"
    __table_args__ = (UniqueConstraint("society_id", "code", name="uq_asset_type_society_code"),)

    code: Mapped[str] = mapped_column(String(40), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(24), nullable=False, default="general")
    mobility: Mapped[str] = mapped_column(String(12), nullable=False, default="movable")
    # location_type code onto which this asset is auto-provisioned (e.g. 'unit'); null = none.
    default_for_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Asset(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """An asset instance attached to ANY location (unit, shaft, lobby, pump room…)."""

    __tablename__ = "assets"

    location_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=False
    )
    type_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("asset_types.id", ondelete="RESTRICT"), nullable=False
    )
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    identifier: Mapped[str | None] = mapped_column(String(80), nullable=True)  # meter no / serial
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    mobility: Mapped[str] = mapped_column(String(12), nullable=False, default="movable")
    make: Mapped[str | None] = mapped_column(String(120), nullable=True)
    provider: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    significance: Mapped[str] = mapped_column(String(12), nullable=False, default="standard")  # high|standard
    ppm_class: Mapped[str | None] = mapped_column(String(40), nullable=True)  # equipment class for PPM (null = not PPM'd)
    installed_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    warranty_until: Mapped[date | None] = mapped_column(Date, nullable=True)
    warranty_provider: Mapped[str | None] = mapped_column(String(120), nullable=True)
    cost: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)  # capital / acquisition cost
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class AssetAttribute(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A configurable typed extended attribute on an asset (nameplate/spec: rated V, HP…)."""

    __tablename__ = "asset_attributes"

    asset_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False
    )
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    value_type: Mapped[str] = mapped_column(String(12), nullable=False, default="text")  # number|text|bool|enum
    unit: Mapped[str | None] = mapped_column(String(16), nullable=True)
    options: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # enum choices
    value: Mapped[str | None] = mapped_column(Text, nullable=True)  # text-encoded value
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
