from __future__ import annotations

from pydantic import BaseModel


class StpDashboardOut(BaseModel):
    date: str
    configured: bool
    inlet_open: float | None
    inlet_close: float | None
    outlet_open: float | None
    outlet_close: float | None
    received_kl: float | None   # inlet_close − inlet_open
    used_kl: float | None       # outlet_close − outlet_open
    bypass_kl: float | None     # untreated bypass flow (direct daily value)
    taken_at: str | None        # when the latest STP reading was captured
