from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel


class TankOut(BaseModel):
    id: UUID            # the tank's location id
    code: str | None
    name: str | None
    service: str
    capacity_kl: Decimal | None
    level_unit: str
    calibration_type: str
    fill_sources: list[str]
    min_reserve_kl: Decimal | None


class TankDetailOut(TankOut):
    cluster_id: UUID | None
    sub_cluster_id: UUID | None
    full_level: Decimal | None
    calibration_points: list
    notes: str | None
    asset_count: int


class TankCreate(BaseModel):
    code: str
    name: str | None = None
    service: str
    capacity_kl: Decimal | None = None
    level_unit: str = "cm"
    fill_sources: list[str] = []


class TankUpdate(BaseModel):
    name: str | None = None
    service: str | None = None
    capacity_kl: Decimal | None = None
    level_unit: str | None = None
    calibration_type: str | None = None
    full_level: Decimal | None = None
    calibration_points: list | None = None
    fill_sources: list[str] | None = None
    min_reserve_kl: Decimal | None = None
    notes: str | None = None
