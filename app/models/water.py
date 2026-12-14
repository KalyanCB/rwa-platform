"""Water topology — tanks. A tank is a location(type=tank) + a tank_detail (1:1),
mirroring unit = location + unit_detail. Stock is NOT stored here — it's derived from
the readings event stream (built later); this table holds the static/config side."""
from decimal import Decimal
from uuid import UUID

from sqlalchemy import ForeignKey, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class TankDetail(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    __tablename__ = "tank_detail"

    location_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    service: Mapped[str] = mapped_column(String(16), nullable=False)  # raw|treated|municipal|emergency|flushing|fire
    capacity_kl: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    level_unit: Mapped[str] = mapped_column(String(8), nullable=False, default="cm")  # cm|m|%
    # calibration: level → volume. none = readings are raw levels until a chart/depth is added.
    calibration_type: Mapped[str] = mapped_column(String(8), nullable=False, default="none")  # none|linear|chart
    full_level: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)  # linear: level at capacity
    calibration_points: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # chart: [{level,volume}]
    # what may fill this tank: board|borewell|tanker|wtp|e1pump
    fill_sources: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    min_reserve_kl: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)  # fire/emergency floor
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
