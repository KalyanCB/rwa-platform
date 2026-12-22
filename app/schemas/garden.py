"""Garden & Landscaping schemas — locations + plant-inventory registry."""
from uuid import UUID

from pydantic import BaseModel

# 3-step plantation layers + common categories (from the MMR form rating guide)
LAYERS = ("tall", "rear", "step5", "climber", "medium", "low", "planter_box")
PLANT_CATEGORIES = ("tree", "shrub", "ground cover", "flowering", "climber", "grass", "hedge", "other")


class GardenObservation(BaseModel):
    id: str
    text: str
    by: str | None = None       # role/tier of whoever recorded it (or "Initial survey")
    at: str | None = None       # ISO date/time recorded


class GardenObservationCreate(BaseModel):
    text: str


class GardenLocationOut(BaseModel):
    id: UUID
    cluster_id: UUID
    cluster_code: str | None = None
    cluster_name: str | None = None
    sub_cluster_id: UUID | None = None
    sub_cluster_name: str | None = None
    code: str
    name: str
    area_type: str | None
    approx_area_sqm: float | None
    planter_boxes: int
    display_order: int
    active: bool
    plant_count: int = 0        # number of active plant-variety lines
    design_total: float = 0     # Σ design_qty across lines
    observations: list[GardenObservation] = []   # field notes on bed condition (attrs.observations)


class GardenPlantCreate(BaseModel):
    layer: str | None = None          # 3/4-step design: tall|medium|low|planter_box
    category: str | None = None
    common_name: str
    botanical_name: str | None = None
    planter_box: str | None = None
    design_qty: float = 0
    length_m: float | None = None     # run/extent planted (metres)
    photo_key: str | None = None      # reference plant photo (upload key)


class GardenPlantUpdate(BaseModel):
    layer: str | None = None
    category: str | None = None
    common_name: str | None = None
    botanical_name: str | None = None
    planter_box: str | None = None
    design_qty: float | None = None
    length_m: float | None = None
    photo_key: str | None = None
    active: bool | None = None


class GardenPlantOut(BaseModel):
    id: UUID
    location_id: UUID
    layer: str | None
    category: str | None
    common_name: str
    botanical_name: str | None
    planter_box: str | None
    design_qty: float
    length_m: float | None
    photo_key: str | None
    display_order: int
    active: bool
