from uuid import UUID

from pydantic import BaseModel


class ClusterSummary(BaseModel):
    id: UUID
    code: str
    name: str
    kind: str
    level_min: int
    level_max: int
    unit_count: int
    living_count: int
    amenity_count: int
    amenity_space_count: int  # standalone amenity locations (e.g. clubhouse)


class UnitBrief(BaseModel):
    id: UUID  # the unit's location id
    code: str | None
    position_index: int | None
    facing: str | None
    area_sqft: float | None
    category: str
    unit_type: str | None
    name: str | None
    occupancy: str


class AmenityBrief(BaseModel):
    id: UUID
    code: str | None
    name: str | None
    area_sqft: float | None
    asset_count: int
    leasable: bool
    lessee: str | None


class FloorUnits(BaseModel):
    sub_cluster_id: UUID
    level_index: int
    code: str
    name: str
    units: list[UnitBrief]
    amenities: list[AmenityBrief] = []


class UnitUpdate(BaseModel):
    area_sqft: float | None = None
    facing: str | None = None
    category: str | None = None
    unit_type: str | None = None
    name: str | None = None
    occupancy: str | None = None


class LocationTypeOut(BaseModel):
    id: UUID
    code: str
    label: str
    category: str
    display_order: int


class SpaceOut(BaseModel):
    id: UUID
    type_code: str
    type_label: str
    category: str
    name: str | None
    area_sqft: float | None
    asset_count: int
    leasable: bool
    lessee: str | None


class LocationOption(BaseModel):
    """A candidate destination location for moving an asset (any location in a sub-cluster)."""
    id: UUID
    code: str | None
    name: str | None
    type_label: str
    asset_count: int


class LeaseUpsert(BaseModel):
    lessee: str | None = None
    status: str = "active"


class ClusterCreate(BaseModel):
    code: str
    name: str
    kind: str = "amenity_block"
    level_min: int = 0
    level_max: int = 0
    basement_count: int = 0


class SubClusterOut(BaseModel):
    id: UUID
    cluster_id: UUID
    code: str
    name: str
    level_index: int
    kind: str


class ClusterUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    kind: str | None = None
    level_min: int | None = None
    level_max: int | None = None
    basement_count: int | None = None


class SubClusterCreate(BaseModel):
    code: str
    name: str
    level_index: int = 0
    kind: str = "floor"


class SubClusterUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    level_index: int | None = None
    kind: str | None = None


class AmenityCreate(BaseModel):
    name: str
    type_code: str = "amenity"


class CommonAreaOut(BaseModel):
    id: UUID
    name: str | None
    area_sqft: float | None
    floor_unit_sqft: float
    pct_of_floor: float | None
    children: list[SpaceOut]


class SpaceCreate(BaseModel):
    type_id: UUID
    name: str | None = None


class LocationUpdate(BaseModel):
    area_sqft: float | None = None
    name: str | None = None
    status: str | None = None


class LocationChild(BaseModel):
    id: UUID
    type_code: str
    type_label: str
    category: str
    name: str | None
    area_sqft: float | None
    asset_count: int
    leasable: bool
    lessee: str | None


class UnitAttrs(BaseModel):
    facing: str | None
    unit_type: str | None
    category: str
    occupancy: str


class LocationDetail(BaseModel):
    id: UUID
    type_code: str
    type_label: str
    category: str        # unit_detail.category for units, else the location-type category
    code: str | None
    name: str | None
    area_sqft: float | None
    status: str
    leasable: bool
    lessee: str | None
    unit: UnitAttrs | None       # present when this location is a unit
    children: list[LocationChild]
    asset_count: int
