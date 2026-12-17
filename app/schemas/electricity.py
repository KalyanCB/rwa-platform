from __future__ import annotations

from pydantic import BaseModel


class EleMeterOut(BaseModel):
    label: str
    role: str                 # common | tower_csp
    key: str | None = None    # sub name (WTP/STP/Clubhouse) or tower code
    name: str | None = None   # tower display name
    consumption: float | None # kWh for the day (None = not enough readings yet)


class EleDashboardOut(BaseModel):
    date: str
    total_kwh: float | None          # HT main daily consumption
    common_kwh: float                # WTP + STP + Clubhouse + Σ tower CSP
    flats_kwh: float | None          # total − common
    pct_common: float | None         # common / total × 100
    ht_kvah: float | None
    power_factor: float | None       # total kWh / kVAh
    max_demand_kva: float | None
    common_meters: list[EleMeterOut]
    towers: list[EleMeterOut]
    missing: list[str]               # meters without enough readings for the day
    configured: bool                 # whether the Electricity template exists
