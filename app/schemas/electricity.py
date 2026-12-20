from __future__ import annotations

from datetime import datetime
from uuid import UUID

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
    # DG running cost — derived from consumed diesel, the ₹/litre rate and DG units generated.
    rate: float | None = None          # ₹ per litre (configured)
    cost: float | None = None          # ₹ = consumed × rate
    per_unit: float | None = None      # ₹ per kWh = cost ÷ DG units generated
    l_per_kwh: float | None = None     # litres burnt per kWh (efficiency; ~0.3 is healthy)
    suspect: bool = False              # efficiency outside the sane band → diesel reading suspect


class EleOutageOut(BaseModel):
    off_at: str | None        # ISO (IST) power-off time
    on_at: str | None         # ISO (IST) power-restored time
    minutes: float | None     # duration of the outage (= DG running window)
    note: str | None = None   # e.g. "DG tripped before power returned"


class ElePowerOut(BaseModel):
    outage_count: int
    outage_minutes: float | None     # Σ outage durations for the day
    outages: list[EleOutageOut]


# ---- Diesel Receipts (feeds the dashboard's 'Received') ----

class DieselReceiptIn(BaseModel):
    received_at: datetime
    supplier: str | None = None
    quantity_l: float
    invoice_no: str | None = None
    vehicle_no: str | None = None
    rate: float | None = None        # ₹/L (optional — it's a purchase)
    amount: float | None = None      # ₹ total (optional)
    verified_by: str | None = None
    reader: str | None = None


class DieselReceiptCreated(BaseModel):
    reading_id: UUID
    receipt_no: str


class DieselReceiptOut(BaseModel):
    reading_id: UUID
    receipt_no: str
    society_name: str
    received_at: datetime
    supplier: str | None
    quantity_l: float | None
    invoice_no: str | None
    vehicle_no: str | None
    rate: float | None
    amount: float | None
    verified_by: str | None
    verified_at: str | None


class EleDashboardOut(BaseModel):
    date: str
    period: str = "day"              # day | week | month — span the consumption covers
    date_from: str | None = None     # first consumption-day of the period (week/month)
    configured: bool                 # whether any Electricity form exists

    # consumption split (HT form)
    total_kwh: float | None          # HT main daily consumption
    common_kwh: float | None         # WTP + STP + Clubhouse + Σ tower CSP; None when none computable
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

    # power failure / DG running (outage windows)
    power: ElePowerOut | None = None

    missing: list[str]               # meters without enough readings for the day
