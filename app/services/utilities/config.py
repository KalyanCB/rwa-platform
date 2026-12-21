"""Lansum Etania static configuration for the Monthly Utilities Book.

These constants are society-specific and change rarely. They are kept in code
(not inferred) so every number in the book is deterministic and auditable. If
Lansum ever revises a tariff or the water slab, it is a one-line, reviewed edit.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# --- Tariffs -----------------------------------------------------------------
EB_RATE = 8.25          # ₹ per unit, grid electricity (Wh Rec.)
DG_RATE = 40.0          # ₹ per unit, diesel-generator backup (Wh Del.)

# Water slab tariff (municipal / HMWSSB)
WATER_IN_SLAB_RATE = 13.5   # ₹/KL within sanctioned slab
WATER_OVER_SLAB_RATE = 54.0  # ₹/KL above slab
WATER_FIXED_CHARGE = 150.0   # ₹ fixed per bill

# Water sanctioned capacity (KL/day). Slab KL = capacity * days_in_month.
WATER_CAPACITY_KLD = 350     # current sanctioned capacity
WATER_CAPACITY_PREV_KLD = 278  # previous capacity (kept for savings comparison)

# --- Estate ------------------------------------------------------------------
TOTAL_SQFT = 1_545_020       # total built-up area, for ₹/sq.ft

# Bank accounts (Kotak) used in the Charges settlement
ACCT_PREPAID = "3907"        # Kotak Prepaid (flats/EV EB + recon gap + flats diesel)
ACCT_UTILITIES = "3945"      # Kotak Utilities (residual electricity / water / tanker / diesel)

# --- Export parameter identifiers (sharedStrings[0] in each export) ----------
PARAM_EB = "Wh Rec."
PARAM_DG = "Wh Del."
PARAM_BALANCE = "Bal. Amount"

# --- Meter classification ----------------------------------------------------
# The prepaid network has 561 meters. Classification is by code pattern:
#   - EG5            -> Ratnadeep (supermarket tenant), billed separately
#   - EV1..EV4       -> EV chargers
#   - <letter>G<n>   -> resident flat (AG1, BG2, CG4, ...), per the FM — only
#                       EG5 (checked first) is the Ratnadeep carve-out
#   - <letter><n>    -> resident flat (A101, G1904, ...)
#   - Dummey/Dummy   -> excluded
# Subtotals (reproduce the FM's sheet exactly):
#   Total     = every meter
#   Ratnadeep = EG5
#   EV        = EV1..EV4
#   Flats     = Total - Ratnadeep - EV   (every other resident flat)
RATNADEEP_CODE = "EG5"
_EV_RE = re.compile(r"^EV\d+$", re.I)
_DUMMY_RE = re.compile(r"^dumm?e?y$", re.I)
# Flat codes: the usual A101..G1904, plus the letter-G-number flats (AG1, CG4, …).
_FLAT_RE = re.compile(r"^[A-G](?:\d{3,4}|G\d+)$")


def classify_meter(code: str) -> str:
    """Return one of: ratnadeep | ev | flat | dummy | other."""
    c = (code or "").strip()
    if c == RATNADEEP_CODE:
        return "ratnadeep"
    if _EV_RE.match(c):
        return "ev"
    if _DUMMY_RE.match(c):
        return "dummy"
    if _FLAT_RE.match(c):
        return "flat"
    return "other"


# Meters that count toward the "Flats" subtotal.
FLATS_SUBTOTAL_CLASSES = {"flat"}


@dataclass(frozen=True)
class Tariffs:
    eb: float = EB_RATE
    dg: float = DG_RATE
    water_in_slab: float = WATER_IN_SLAB_RATE
    water_over_slab: float = WATER_OVER_SLAB_RATE
    water_fixed: float = WATER_FIXED_CHARGE


DEFAULT_TARIFFS = Tariffs()


# --- Common sheet ×1000 rule -------------------------------------------------
# A subset of the Common-sheet panel meters read in MWh-scale units, so their
# consumption formula multiplies the reading difference by 1000. The set is keyed
# by the exact panel label as it appears in the Common sheet "Panel" column.
# (All CSP A–G + Club House + STP + WTP, plus four specific sub-meters.)
COMMON_X1000_PANELS = {
    "A CSP", "B CSP", "C CSP", "D CSP", "E CSP", "F CSP", "G CSP",
    "CLUB HOUSE", "STP", "WTP",
    "B",  # Fire-Pump panel "B" (its row; A/C–G fire pumps are NOT ×1000)
    "Ground floor to 7th floor A/C Out door ",
    "Security room,CRM AC and CCTV room lights,near clubhouse panel lights , "
    "main gate celing entrance lights ,gate no.2 lights ramp lights",
    "6th floor office room",
}
