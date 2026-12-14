from decimal import Decimal
from uuid import UUID

from sqlalchemy import ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class FloorTemplate(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A replicable typical-floor layout, shared across clusters (e.g. Towers A & B)."""

    __tablename__ = "floor_templates"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[str | None] = mapped_column(String(500), nullable=True)


class FloorTemplateUnit(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One unit slot in a floor template: position, facing, area, default category."""

    __tablename__ = "floor_template_units"

    template_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("floor_templates.id", ondelete="CASCADE"), nullable=False
    )
    position_index: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str | None] = mapped_column(String(16), nullable=True)
    facing: Mapped[str | None] = mapped_column(String(4), nullable=True)
    area_sqft: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    category: Mapped[str] = mapped_column(String(16), nullable=False, default="living")
    unit_type: Mapped[str | None] = mapped_column(String(32), nullable=True)


class Cluster(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A living-space cluster: high-rise Tower or villa Sector."""

    __tablename__ = "clusters"
    __table_args__ = (UniqueConstraint("society_id", "code", name="uq_cluster_society_code"),)

    code: Mapped[str] = mapped_column(String(16), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="high_rise")
    level_min: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    level_max: Mapped[int] = mapped_column(Integer, nullable=False, default=19)
    basement_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    template_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("floor_templates.id", ondelete="SET NULL"), nullable=True
    )
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class SubCluster(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A level within a cluster: high-rise Floor or villa Avenue."""

    __tablename__ = "sub_clusters"
    __table_args__ = (UniqueConstraint("cluster_id", "level_index", name="uq_subcluster_cluster_level"),)

    cluster_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False
    )
    code: Mapped[str] = mapped_column(String(16), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="floor")
    level_index: Mapped[int] = mapped_column(Integer, nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class UnitOverride(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A per-(level, position) exception applied during generation:
    action='absent' removes the slot; action='repurpose' turns it into an amenity."""

    __tablename__ = "unit_overrides"
    __table_args__ = (
        UniqueConstraint("cluster_id", "level_index", "position_index", name="uq_override_cluster_level_pos"),
    )

    cluster_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False
    )
    level_index: Mapped[int] = mapped_column(Integer, nullable=False)
    position_index: Mapped[int] = mapped_column(Integer, nullable=False)
    action: Mapped[str] = mapped_column(String(16), nullable=False)  # absent | repurpose
    category: Mapped[str | None] = mapped_column(String(16), nullable=True)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
