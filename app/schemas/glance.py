from __future__ import annotations

from pydantic import BaseModel


class GlanceEB(BaseModel):
    kva_recorded: float | None          # peak max-demand over the period
    flats_units: float | None
    common_units: float | None
    total_units: float | None


class GlancePower(BaseModel):
    had_failure: bool
    outage_minutes: float | None
    dg_running_hours: float | None      # = outage duration (DG runs the window)
    dg_units: float | None


class GlanceDGDiesel(BaseModel):
    name: str
    litres: float | None


class GlanceDiesel(BaseModel):
    opening: float | None
    received: float | None
    consumed: float | None
    closing: float | None
    per_dg: list[GlanceDGDiesel]
    in_dg_sets: float | None
    in_barrels: float | None


class GlanceFireTank(BaseModel):
    block: str
    kl: float | None


class GlanceWater(BaseModel):
    previous_stock: float | None
    manjeera_received: float | None
    borewell_received: float | None
    tanker_received: float | None
    present_stock: float | None
    total_consumption: float | None
    fire_tanks: list[GlanceFireTank]


class GlanceFireAlarm(BaseModel):
    block: str
    status: str                 # normal | activated | unknown (day); for a period, see count
    count: int = 0              # number of days with an activation over the period


class GlanceLifts(BaseModel):
    passenger_working: int | None
    passenger_total: int | None
    service_working: int | None
    service_total: int | None


class GlanceStp(BaseModel):
    inlet_received: float | None
    outlet_used: float | None
    bypass: float | None


class GlanceOut(BaseModel):
    period: str                 # today | yesterday | week | month
    from_date: str
    to_date: str
    label: str
    eb: GlanceEB
    power: GlancePower
    diesel: GlanceDiesel
    water: GlanceWater
    fire_alarm: list[GlanceFireAlarm]
    lifts: GlanceLifts
    stp: GlanceStp
