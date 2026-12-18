"""52-week PPM calendar generator.

Deterministic, read-time planner: given the PPM-scoped assets (those with a ppm_class),
lay each one's services across the year from its class cadence. Two rules make it a real plan,
not just "due = last + interval":

  * workload smoothing — each asset gets a stable phase offset (hashed from its id) so services
    of the same cadence don't all pile onto week 1; the per-week load comes out even.
  * statutory anchoring — for regulated classes the deepest service is pinned into a compliance
    window (e.g. fire gear before monsoon) instead of floating on the phase.

No persistence yet — the plan is reproducible from the register + taxonomy. Execution/tracking
(marking a week done, overdue) is a later layer.
"""
from __future__ import annotations

import hashlib

from app.ppm.taxonomy import LEVEL_DAYS

WEEKS = 52
LEVEL_CODE = {"weekly": "W", "monthly": "M", "quarterly": "Q", "half_yearly": "H", "annual": "A"}
LEVEL_RANK = {"W": 0, "M": 1, "Q": 2, "H": 3, "A": 4}

# Week to pin a statutory class's deepest service into (a compliance window per system).
ANCHOR_WEEK = {"Fire & Safety": 18, "Electrical": 44, "HVAC": 10, "Plumbing": 22, "Mechanical": 30}


def _phase(asset_id: str, salt: str, span: int) -> int:
    h = int(hashlib.md5(f"{asset_id}:{salt}".encode()).hexdigest()[:8], 16)
    return h % max(span, 1)


def plan_asset(asset_id: str, levels: tuple[str, ...], system: str, statutory: bool) -> dict[int, str]:
    """Return {week(1..52): level_code} for one asset."""
    cells: dict[int, str] = {}

    def place(wk: int, code: str) -> None:
        wk = (wk - 1) % WEEKS + 1
        prev = cells.get(wk)
        if prev is None or LEVEL_RANK[code] > LEVEL_RANK[prev]:
            cells[wk] = code

    for level in levels:
        code = LEVEL_CODE.get(level)
        if not code:
            continue
        days = LEVEL_DAYS.get(level, 365)
        count = max(1, round(365 / days))          # services/yr: monthly 12, quarterly 4, half 2, annual 1
        span = WEEKS / count                        # weeks between services
        offset = _phase(asset_id, level, WEEKS)     # start week spread across the whole year (smooths load)
        for i in range(count):
            place(offset + round(i * span) + 1, code)

    # Statutory: pin the deepest service into the compliance window (small per-asset jitter to smooth).
    if statutory and levels:
        deepest = max((LEVEL_CODE[l] for l in levels if l in LEVEL_CODE),
                      key=lambda c: LEVEL_RANK[c], default=None)
        if deepest:
            base = ANCHOR_WEEK.get(system, 26)
            place(base + _phase(asset_id, "anchor", 5) - 2, deepest)
    return cells


def weekly_load(rows_cells: list[dict[int, str]]) -> list[int]:
    """Count services per week across all assets (for the smoothing/workload bar)."""
    load = [0] * WEEKS
    for cells in rows_cells:
        for wk in cells:
            load[wk - 1] += 1
    return load
