from __future__ import annotations

from pydantic import BaseModel


class EleMeterOut(BaseModel):
    label: str
    role: str                 # common | tower_csp | dg_kwh
    key: str | None = None    # sub name (WTP/STP/Clubhouse), tower code, or DG index
    name: str | None = None   # display name
    consumption: float | None # units for the day (None = not enough readings yet)


class EleDieselOut(BaseModel):
    opening: float | None
    received: float | None
    consumed: float | None
    closing: float | None     # opening + received − consumed


class EleDashboardOut(BaseModel):
    date: str
    configured: bool                 # whether any Electricity form exists

    # consumption split (HT form)
    total_kwh: float | None          # HT main daily consumption
    common_kwh: float                # WTP + STP + Clubhouse + Σ tower CSP
    flats_kwh: float | None          # total − common
    pct_common: float | None         # common / total × 100
    ht_kvah: float | None
    power_factor: float | None       # total kWh / kVAh
    max_demand_kva: float | None
    common_meters: list[EleMeterOut]
    towers: list[EleMeterOut]

    # DG generation (DG Unit Generation form)
    dg_units_total: float | None     # Σ per-DG daily units
    dg_meters: list[EleMeterOut]

    # diesel (Diesel Stock form)
    diesel: EleDieselOut | None

    missing: list[str]               # meters without enough readings for the day
