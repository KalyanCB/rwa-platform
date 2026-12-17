from __future__ import annotations

from pydantic import BaseModel


class FireBlockOut(BaseModel):
    block: str              # tower/block code
    name: str               # display name
    status: str             # normal | activated | unknown
    note: str | None        # floor/flat detail when activated
    taken_at: str | None


class FireDashboardOut(BaseModel):
    date: str
    configured: bool
    any_activated: bool
    activated_count: int
    blocks: list[FireBlockOut]
    taken_at: str | None    # latest capture across blocks
