"""Garden & Landscaping — location structure + plant inventory registry.

The location structure blends into the existing spatial model: a garden LOCATION hangs
off a cluster (the block/tower, e.g. Areva = A Block) and, where the area sits on a tower's
podium, a sub_cluster (the Podium level). Amenity areas that don't follow the tower pattern
(Central Lawn, Temple, Gates …) attach to the shared Podium cluster directly (sub_cluster null).

Each location carries a plant-inventory registry (one row per variety / planter box) with the
DESIGN (expected) quantity — fed in gradually. Monthly counts, the daily garden checklist and the
MMR aggregation build on top of this foundation and arrive in later migrations.
"""
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class GardenLocation(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One garden/landscaping location — e.g. 'A Block – North' on Areva's podium.

    Maps onto the form's 44 sections: cluster_id = the block/tower (or the shared Podium
    cluster for amenity areas), sub_cluster_id = the Podium level when it sits on a tower.
    """

    __tablename__ = "garden_locations"
    __table_args__ = (UniqueConstraint("society_id", "code", name="uq_garden_location_code"),)

    cluster_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False
    )
    sub_cluster_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True
    )
    code: Mapped[str] = mapped_column(String(24), nullable=False)          # e.g. A-N
    name: Mapped[str] = mapped_column(String(160), nullable=False)         # A Block – North
    area_type: Mapped[str | None] = mapped_column(String(60), nullable=True)  # Block periphery | Lawn | …
    approx_area_sqm: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    planter_boxes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class GardenPlant(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A plant-variety line in a location's inventory registry (the DESIGN/expected plan).

    One row per variety (and per planter box). Monthly health counts reference this registry;
    carried forward month to month. Fed in gradually by the Garden Supervisor / MC.
    """

    __tablename__ = "garden_plants"

    location_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("garden_locations.id", ondelete="CASCADE"), nullable=False
    )
    layer: Mapped[str | None] = mapped_column(String(24), nullable=True)      # 3-step: tall|medium|low|planter_box
    category: Mapped[str | None] = mapped_column(String(40), nullable=True)   # tree|shrub|ground cover|flowering|…
    common_name: Mapped[str] = mapped_column(String(120), nullable=False)
    botanical_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    planter_box: Mapped[str | None] = mapped_column(String(120), nullable=True)  # planter box id & location
    design_qty: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=0)
    length_m: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)  # run/extent planted (m)
    photo_key: Mapped[str | None] = mapped_column(String(200), nullable=True)        # reference plant photo (upload key)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
