from datetime import date
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AssetTypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    label: str
    category: str
    mobility: str
    display_order: int


class AssetTypeCreate(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    label: str = Field(min_length=1, max_length=120)
    category: str = "general"
    mobility: str = "movable"
    display_order: int = 0


class AssetOut(BaseModel):
    id: UUID
    location_id: UUID
    type_id: UUID
    type_code: str
    type_label: str
    name: str | None
    identifier: str | None
    quantity: int
    mobility: str
    make: str | None
    provider: str | None
    status: str
    significance: str
    installed_on: date | None
    warranty_until: date | None
    warranty_provider: str | None
    cost: Decimal | None
    attrs: dict


class AssetAttrOut(BaseModel):
    id: UUID
    label: str
    value_type: str      # number | text | bool | enum
    unit: str | None
    options: list[str]
    value: str | None
    display_order: int


class AssetAttrCreate(BaseModel):
    label: str
    value_type: str = "text"
    unit: str | None = None
    options: list[str] = []
    value: str | None = None
    display_order: int = 0


class AssetAttrUpdate(BaseModel):
    label: str | None = None
    value_type: str | None = None
    unit: str | None = None
    options: list[str] | None = None
    value: str | None = None
    display_order: int | None = None


class AssetBrief(BaseModel):
    id: UUID
    name: str | None
    identifier: str | None
    make: str | None
    type_code: str
    type_label: str
    status: str
    significance: str
    location_id: UUID
    location_code: str | None
    location_name: str | None
    location_parent_id: UUID | None
    sub_cluster_id: UUID | None
    sub_cluster_name: str | None
    cluster_id: UUID | None
    cluster_name: str | None


class AssetCreate(BaseModel):
    type_id: UUID
    name: str | None = Field(default=None, max_length=120)
    identifier: str | None = Field(default=None, max_length=80)
    quantity: int = 1
    make: str | None = Field(default=None, max_length=120)
    provider: str | None = Field(default=None, max_length=120)
    status: str = "active"
    significance: str = "standard"
    cost: Decimal | None = None
    installed_on: date | None = None
    attrs: dict | None = None


class AssetMove(BaseModel):
    location_id: UUID


class AssetUpdate(BaseModel):
    type_id: UUID | None = None
    name: str | None = None
    identifier: str | None = None
    quantity: int | None = None
    make: str | None = None
    provider: str | None = None
    status: str | None = None
    significance: str | None = None
    cost: Decimal | None = None
    installed_on: date | None = None
    warranty_until: date | None = None
    warranty_provider: str | None = None
    attrs: dict | None = None
