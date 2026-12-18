"""PPM equipment taxonomy + name→class classifier — the shared, product-level library.

Mined from the Lansum Etania 52-week PPM calendar. This holds *procedures* (which service
levels each equipment class needs, default responsibility, statutory cadence) — NOT asset
attributes. The asset register stays the source of truth for make/serial/location; an asset
is bound to PPM only by its `ppm_class`, which these rules auto-suggest from the existing
name/identifier. Lights, furniture, meters match nothing and stay out of PPM scope.

Levels use the sheet's own cadences. `statutory` marks a legal floor the scheduler must honor.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

# Service levels and their nominal cadence in days (the calendar smooths around these).
LEVEL_DAYS = {"monthly": 30, "quarterly": 91, "half_yearly": 182, "annual": 365}


@dataclass(frozen=True)
class EquipmentClass:
    key: str
    label: str
    system: str                      # Electrical | HVAC | Mechanical | Fire & Safety | Plumbing
    levels: tuple[str, ...]          # service depths performed across the year
    responsibility: str              # inhouse | vendor | oem
    statutory: bool = False          # regulated cadence — scheduler won't go below it
    patterns: tuple[str, ...] = field(default=())   # name/identifier regexes (first match wins)


# Ordered: specific before generic. The classifier walks this list and takes the first hit.
CLASSES: tuple[EquipmentClass, ...] = (
    # ---- Electrical (HT / LT distribution) ----
    EquipmentClass("transformer", "Transformer", "Electrical", ("annual",), "vendor", True, (r"TRANSFORMER|TRAFO",)),
    EquipmentClass("ht_panel", "HT / Metering Panel", "Electrical", ("annual",), "vendor", True, (r"11\s?KV|\bHT\b PANEL|METERING PANEL|MAIN I/?C|INCOMING VCB",)),
    EquipmentClass("vcb", "VCB Breaker", "Electrical", ("annual",), "vendor", True, (r"\bVCB\b",)),
    EquipmentClass("acb_pcc", "PCC / ACB Panel", "Electrical", ("annual",), "vendor", False, (r"\bACB\b|\bPCC\b",)),
    EquipmentClass("capacitor", "Capacitor / APFC", "Electrical", ("monthly", "quarterly"), "inhouse", False, (r"CAPACITOR|\bAPFC\b",)),
    EquipmentClass("csp_panel", "CSP Panel", "Electrical", ("monthly", "quarterly"), "inhouse", False, (r"\bCSP\b",)),
    EquipmentClass("raising_main", "Raising Main", "Electrical", ("monthly", "quarterly"), "inhouse", False, (r"RAIS\w*\s?MAIN|RIS\w*\s?MAIN",)),
    EquipmentClass("lighting_panel", "Common-area Lighting Panel", "Electrical", ("monthly", "quarterly"), "inhouse", False, (r"LIGHTING PANEL|COMMON AREA LIGHT",)),
    EquipmentClass("fire_alarm_panel", "Fire Alarm Panel", "Electrical", ("quarterly",), "vendor", True, (r"FIRE ALARM|FIRE PANEL|\bFACP\b",)),
    EquipmentClass("pa_system", "PA System", "Electrical", ("quarterly",), "vendor", False, (r"\bPA\b SYSTEM|PUBLIC ADDRESS",)),
    EquipmentClass("cctv", "CCTV", "Electrical", ("monthly",), "vendor", False, (r"\bCCTV\b|\bNVR\b|\bDVR\b|CAMERA",)),
    # ---- Fans / ventilation ----
    EquipmentClass("jet_fan", "Jet Fan", "Electrical", ("quarterly",), "inhouse", False, (r"JET FAN",)),
    EquipmentClass("axial_fan", "Axial Fan", "Electrical", ("quarterly",), "inhouse", False, (r"AXIAL FAN",)),
    EquipmentClass("exhaust_fan", "Exhaust / Ventilation Fan", "Electrical", ("quarterly",), "inhouse", False, (r"EXHAUST|VENTIL",)),
    # ---- Gensets ----
    EquipmentClass("dg_set", "DG Set", "Electrical", ("monthly", "annual"), "inhouse", True, (r"\bDG[-\s]?\d|DIESEL GEN|\bGENSET\b",)),
    # ---- Fire pumps (statutory) ----
    EquipmentClass("jockey_pump", "Jockey Pump", "Fire & Safety", ("monthly",), "inhouse", True, (r"JOCK",)),
    EquipmentClass("sprinkler_pump", "Sprinkler Pump", "Fire & Safety", ("monthly",), "inhouse", True, (r"SPRINKLER",)),
    EquipmentClass("hydrant_main_pump", "Hydrant Main Pump", "Fire & Safety", ("monthly",), "inhouse", True, (r"MAIN PUMP|HYDRANT",)),
    # ---- Water / plumbing pumps ----
    EquipmentClass("hydropneumatic", "Hydro-pneumatic Pump", "Plumbing", ("monthly",), "vendor", False, (r"HYDRO\s?PN|HYDRO",)),
    EquipmentClass("submersible", "Submersible / Borewell Pump", "Plumbing", ("monthly",), "vendor", False, (r"SUBMERG|SUBMERS|BOREWELL",)),
    EquipmentClass("booster_pump", "Booster Pump", "Plumbing", ("monthly",), "inhouse", False, (r"BOOSTER",)),
    EquipmentClass("transfer_pump", "Transfer Pump", "Plumbing", ("monthly",), "inhouse", False, (r"TRANSFER PUMP",)),
    EquipmentClass("sump_pump", "Sump / Dewatering Pump", "Plumbing", ("monthly",), "inhouse", False, (r"SUMP PUMP|DEWATER",)),
    EquipmentClass("domestic_pump", "Domestic Supply Pump", "Plumbing", ("monthly",), "inhouse", False, (r"DOMESTIC|KITCHEN SUPPLY|SUPPLY PUMP|FLUSH",)),
    EquipmentClass("fountain_pump", "Water-fountain Pump", "Plumbing", ("monthly",), "inhouse", False, (r"FOUNTAIN",)),
    EquipmentClass("wtp", "WTP", "Plumbing", ("monthly",), "inhouse", False, (r"\bWTP\b|W\.T\.P|WATER TREAT",)),
    # ---- STP ----
    EquipmentClass("stp_pump", "STP Pump / Motor", "Mechanical", ("monthly",), "inhouse", False, (r"\bSTP\b.*(PUMP|MOTOR)|STPS|STPMP",)),
    EquipmentClass("stp_blower", "STP Blower", "Mechanical", ("monthly",), "inhouse", False, (r"BLOWER|\bBLW\b",)),
    # ---- HVAC ----
    EquipmentClass("cassette_ac", "Cassette AC", "HVAC", ("quarterly",), "vendor", False, (r"CASSETTE",)),
    EquipmentClass("ductable_ac", "Ductable AC", "HVAC", ("quarterly",), "vendor", False, (r"DUCTABLE|DUCTED",)),
    EquipmentClass("vrf_odu", "VRF / ODU", "HVAC", ("quarterly",), "vendor", False, (r"\bODU\b|\bVRF\b|\bVRV\b|OUTDOOR UNIT",)),
    EquipmentClass("split_ac", "Split AC", "HVAC", ("quarterly",), "vendor", False, (r"SPLIT AC|SPLIT UNIT|HI-?WALL",)),
    # ---- Lifts (OEM, statutory) ----
    EquipmentClass("passenger_lift", "Passenger Lift", "Mechanical", ("monthly",), "oem", True, (r"PASSENGER LIFT|\bP\d{1,2}\b.*LIFT",)),
    EquipmentClass("service_lift", "Service Lift", "Mechanical", ("monthly",), "oem", True, (r"SERVICE LIFT",)),
    # ---- Generic fallbacks (still PPM-relevant, just unspecific) ----
    EquipmentClass("motor_panel", "Motor / Distribution Panel", "Electrical", ("quarterly",), "inhouse", False, (r"MOTOR PANEL|\bMCC\b|DISTRIBUTION BOARD|\bPANEL\b",)),
    EquipmentClass("pump_generic", "Pump (unspecified)", "Mechanical", ("monthly",), "inhouse", False, (r"\bPUMP\b|\bMOTOR\b",)),
    EquipmentClass("lift_generic", "Lift (unspecified)", "Mechanical", ("monthly",), "oem", True, (r"\bLIFT\b|ELEVATOR",)),
)

BY_KEY: dict[str, EquipmentClass] = {c.key: c for c in CLASSES}

# Explicitly non-PPM — match these to keep them out even if a generic rule might catch them.
_EXCLUDE = re.compile(
    r"\bLED\b|TUBE\s?LIGHT|\bTUBELIGHT\b|\bLAMP\b|BULB|SOFA|CHAIR|TABLE|PAINTING|FRAME|CURTAIN|"
    r"\bPC\b|LAPTOP|PRINTER|DESKTOP|\bTV\b|\bMETER\b|\bMTR\b|\bKWH\b|SWITCH\s?SOCKET",
    re.I,
)

_RULES: tuple[tuple[str, re.Pattern], ...] = tuple(
    (c.key, re.compile(p, re.I)) for c in CLASSES for p in c.patterns
)


def classify(name: str | None, identifier: str | None) -> str | None:
    """Suggest an equipment class from an asset's existing name/identifier. None = not PPM'd."""
    s = f"{name or ''} {identifier or ''}".strip()
    if not s or _EXCLUDE.search(s):
        return None
    for key, pat in _RULES:
        if pat.search(s):
            return key
    return None
