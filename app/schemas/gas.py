from __future__ import annotations

from pydantic import BaseModel


class GasBankOut(BaseModel):
    bank: str                      # "A,B&C" | "D&E" | "F&G"
    active: int | None
    standby: int | None
    full: int | None
    empty: int | None
    total: int | None              # active + standby + full + empty


class GasPressureOut(BaseModel):
    point: str                     # "A,B&C · Front side", "D&E · Second", …
    value: float | None
    unit: str


class GasDashboardOut(BaseModel):
    date: str
    configured: bool               # whether any Gas form exists

    # Gas Bank Report (daily cylinder counts)
    banks: list[GasBankOut]
    grand_active: int | None
    grand_standby: int | None
    grand_full: int | None
    grand_empty: int | None
    grand_total: int | None
    purchased_today: float | None  # cylinders purchased on this day
    bank_taken_at: str | None

    # Gas Pressure Log (every 1-2 hrs — latest round of the day)
    pressures: list[GasPressureOut]
    basement_status: str | None    # OK | Issue | None
    pressure_taken_at: str | None
