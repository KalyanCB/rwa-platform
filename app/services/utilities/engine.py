"""Deterministic compute engine for the Monthly Utilities Book.

Pure arithmetic mirroring the FM's sheet formulas (see
docs/fm-monthly-utilities-workflow.md). Given the parsed exports plus the hand
inputs, it reproduces every derived value in the book. No AI, no estimation.

The per-meter primary values (EB/DG consumption, closing balances, recharges)
come from the parsers; this module layers the derivations:
  subtotals → Recon → Solar → Common → Vendor → Overall → Water/Bills → Charges.
"""

from __future__ import annotations

import calendar
import datetime as _dt
from dataclasses import dataclass, field

from . import config


# ---------------------------------------------------------------------------
# Inputs
# ---------------------------------------------------------------------------
@dataclass
class ManualInputs:
    """Everything a human provides for one month (besides the 4 exports)."""

    period_month: _dt.date                      # 1st of the billing month (e.g. 2026-11-01)
    # hand-read meters: label -> {this_month_1st: reading, next_month_1st: reading}
    common_readings: dict[str, dict[str, float]] = field(default_factory=dict)
    vendor_readings: dict[str, dict[str, float]] = field(default_factory=dict)
    solar_readings: dict[str, dict[str, float]] = field(default_factory=dict)
    common_x1000: set[str] = field(default_factory=set)   # which common panels ×1000
    # Overall
    total_units: float | None = None            # whole-estate main-HT units
    common_known_units: float | None = None      # usually = Common sheet total (auto)
    # recharge adjustments: flat -> ₹ to EXCLUDE (meter-swap carry-over), + remark
    recharge_excludes: dict[str, float] = field(default_factory=dict)
    recharge_remarks: dict[str, str] = field(default_factory=dict)
    # meter-swap opening-balance overrides: flat -> ₹ opening balance (replaces export)
    balance_open_overrides: dict[str, float] = field(default_factory=dict)
    # occupancy remarks for low-EB flats: flat -> remark
    occupancy_remarks: dict[str, str] = field(default_factory=dict)
    # Water
    metro_water_kl: float | None = None
    tanker_water_kl: float | None = None
    metro_water_bill: float | None = None
    tanker_water_bill: float | None = None
    water_late_fee: float = 0.0
    eb_late_fee: float = 0.0
    # Charges (Accountant)
    electricity_bill: float | None = None       # whole-estate DISCOM bill ₹
    diesel_bill: float | None = None
    recon_gap: float = 0.0                       # carried ₹ (Recon gap total) — usually ~0

    def next_month(self) -> _dt.date:
        y, m = self.period_month.year, self.period_month.month
        return _dt.date(y + 1, 1, 1) if m == 12 else _dt.date(y, m + 1, 1)


# ---------------------------------------------------------------------------
# Results
# ---------------------------------------------------------------------------
@dataclass
class FlatRow:
    flat: str
    classification: str
    eb_units: float
    dg_units: float
    opening_balance: float | None
    closing_balance: float | None
    recharge_total: float
    recharge_remark: str = ""
    monthly_consumption: float | None = None     # Recon: open − close + recharge
    charge: float | None = None                  # EB*8.25 + DG*40
    gap: float | None = None                     # charge − monthly_consumption
    eb_remark: str = ""
    low_eb: bool = False
    exceptions: list[dict] = field(default_factory=list)  # [{code, severity, detail}]


@dataclass
class Subtotals:
    eb_total: float
    eb_ratnadeep: float
    eb_flats: float
    eb_ev: float
    dg_total: float
    dg_ratnadeep: float
    dg_flats: float
    dg_ev: float


@dataclass
class BookResult:
    period_month: _dt.date
    flats: list[FlatRow]
    subtotals: Subtotals
    solar: dict[str, float]
    common: dict[str, float]
    common_total: float
    vendor: dict[str, float]
    vendor_total: float
    overall: dict[str, float]
    water: dict[str, float]
    charges: dict[str, float]
    crosschecks: dict[str, dict] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Per-flat + subtotals (Steps 1–4)
# ---------------------------------------------------------------------------
def compute_flat_rows(
    eb_cons: dict[str, float],
    dg_cons: dict[str, float],
    open_bal: dict[str, float],
    close_bal: dict[str, float],
    recharges: dict[str, float],
    manual: ManualInputs,
    tariffs: config.Tariffs = config.DEFAULT_TARIFFS,
    low_eb_threshold: float = 100.0,
) -> list[FlatRow]:
    """Build the combined per-flat view (EB/DG Mthly + Balances + Recharges + Recon).

    Reproduces: Recon monthly consumption = opening − closing + recharge;
    charge = EB×rate + DG×rate; gap = charge − monthly. Applies FM recharge
    excludes (meter-swap carry-over) and flags low-EB flats for occupancy remarks.
    """
    codes = [c for c in eb_cons.keys() if config.classify_meter(c) != "dummy"]
    rows: list[FlatRow] = []
    for code in codes:
        cls = config.classify_meter(code)
        eb = eb_cons.get(code, 0.0)
        dg = dg_cons.get(code, 0.0)
        ob = manual.balance_open_overrides.get(code, open_bal.get(code))
        cb = close_bal.get(code)
        rc = recharges.get(code, 0.0)
        excl = manual.recharge_excludes.get(code, 0.0)
        rc_billed = round(rc - excl, 2)

        monthly = charge = gap = None
        if ob is not None and cb is not None:
            monthly = round(ob - cb + rc_billed, 2)
            charge = round(eb * tariffs.eb + dg * tariffs.dg, 2)
            gap = round(charge - monthly, 2)

        row = FlatRow(
            flat=code,
            classification=cls,
            eb_units=eb,
            dg_units=dg,
            opening_balance=ob,
            closing_balance=cb,
            recharge_total=rc_billed,
            recharge_remark=manual.recharge_remarks.get(code, ""),
            monthly_consumption=monthly,
            charge=charge,
            gap=gap,
            eb_remark=manual.occupancy_remarks.get(code, ""),
            low_eb=(cls == "flat" and eb < low_eb_threshold),
        )
        rows.append(row)
    return rows


# ---------------------------------------------------------------------------
# Per-flat EB/DG exceptions (Step 5 — reconciliation flags)
# ---------------------------------------------------------------------------
# Deterministic, no inference. severity "integrity" (meter/data error) and
# "money" are hard (surface a cross-check that gates a silent finalize);
# "occupancy" is soft (prompts an FM remark, like today's EB<100).
EXC_GAP_TOL = 20.0        # ₹ |charge − wallet-derived consumption| beyond this
EXC_LOW_EB = 100.0        # units — low draw (occupancy), today's only flag
EXC_ZERO_PRIOR = 50.0     # a flat that drew > this before and now reads 0 is suspicious
EXC_SPIKE_PCT = 200.0     # EB jumped ≥ this % vs last month
EXC_DROP_PCT = 60.0       # EB fell ≥ this % vs last month (non-zero)

_SEV_RANK = {"integrity": 0, "money": 1, "occupancy": 2}


def compute_flat_exceptions(
    rows: list[FlatRow],
    *,
    prior_eb: dict[str, float] | None = None,     # last month's EB units per flat
    prior_eb_2: dict[str, float] | None = None,   # two months ago
    gap_tol: float = EXC_GAP_TOL,
    low_eb: float = EXC_LOW_EB,
) -> list[FlatRow]:
    """Attach a deterministic exception list to each FLAT row (in place + returned).

    Integrity/money flags are data or ₹ errors; occupancy flags prompt an FM
    remark. Month-on-month flags (spike / drop / stuck-at-zero) are only emitted
    when prior-month EB is available (from the carried-forward history).
    """
    prior_eb = prior_eb or {}
    prior_eb_2 = prior_eb_2 or {}
    for r in rows:
        if r.classification != "flat":
            continue
        exc: list[dict] = []
        eb, dg = r.eb_units, r.dg_units
        pe = prior_eb.get(r.flat)
        pe2 = prior_eb_2.get(r.flat)

        # --- integrity (hard) ---
        if eb is not None and eb < 0:
            exc.append({"code": "eb_reversed", "severity": "integrity",
                        "detail": "EB meter went backwards — reset/rollover/swap"})
        if dg is not None and dg < 0:
            exc.append({"code": "dg_reversed", "severity": "integrity",
                        "detail": "DG meter went backwards — reset/rollover/swap"})
        if r.gap is not None and abs(r.gap) > gap_tol:
            exc.append({"code": "recon_gap", "severity": "integrity",
                        "detail": f"Charge vs wallet mismatch ₹{r.gap:.0f} (> ₹{gap_tol:.0f})"})

        # stuck / faulty meter: was drawing, now flat-zero (and stayed zero)
        stuck = False
        if eb == 0 and pe is not None:
            if pe == 0 and pe2 is not None and pe2 > EXC_ZERO_PRIOR:
                exc.append({"code": "stuck_zero", "severity": "integrity",
                            "detail": "Zero a 2nd month after real use — likely meter fault"})
                stuck = True
            elif pe > EXC_ZERO_PRIOR:
                exc.append({"code": "dropped_to_zero", "severity": "integrity",
                            "detail": f"Dropped to 0 from {pe:.0f}u last month — check meter"})
                stuck = True

        # --- money (hard) ---
        if r.closing_balance is not None and r.closing_balance < 0:
            exc.append({"code": "wallet_overdrawn", "severity": "money",
                        "detail": f"Closing wallet ₹{r.closing_balance:.0f} (below 0)"})

        # --- occupancy (soft) ---
        if eb == 0 and not stuck:
            exc.append({"code": "zero_draw", "severity": "occupancy",
                        "detail": "No EB consumption this month"})
        elif eb is not None and 0 < eb < low_eb:
            exc.append({"code": "low_draw", "severity": "occupancy",
                        "detail": f"EB {eb:.0f}u (< {low_eb:.0f})"})

        # month-on-month swing (needs history, non-zero base, non-zero now)
        if eb is not None and pe is not None and pe > 0 and eb > 0:
            pct = (eb - pe) / pe * 100.0
            if pct >= EXC_SPIKE_PCT:
                exc.append({"code": "mom_spike", "severity": "occupancy",
                            "detail": f"EB up {pct:.0f}% vs last month ({pe:.0f}→{eb:.0f}u)"})
            elif pct <= -EXC_DROP_PCT:
                exc.append({"code": "mom_drop", "severity": "occupancy",
                            "detail": f"EB down {abs(pct):.0f}% vs last month ({pe:.0f}→{eb:.0f}u)"})

        exc.sort(key=lambda e: _SEV_RANK.get(e["severity"], 9))
        r.exceptions = exc
    return rows


def compute_subtotals(
    eb_cons: dict[str, float], dg_cons: dict[str, float]
) -> Subtotals:
    """Total / Ratnadeep / Flats / EV subtotals (reproduces EB Mthly 563–566)."""

    def rollup(cons: dict[str, float]) -> tuple[float, float, float, float]:
        total = ratna = flats = ev = 0.0
        for code, v in cons.items():
            cls = config.classify_meter(code)
            if cls == "dummy":
                continue
            total += v
            if cls == "ratnadeep":
                ratna += v
            elif cls == "ev":
                ev += v
            elif cls in config.FLATS_SUBTOTAL_CLASSES:
                flats += v
        return round(total, 2), round(ratna, 2), round(flats, 2), round(ev, 2)

    et, er, ef, ee = rollup(eb_cons)
    dt_, dr, df, de = rollup(dg_cons)
    return Subtotals(et, er, ef, ee, dt_, dr, df, de)


# ---------------------------------------------------------------------------
# Hand-read meter sheets (Steps 5–8)
# ---------------------------------------------------------------------------
def _reading_diff(
    readings: dict[str, dict[str, float]], this_key: str, next_key: str,
    x1000: set[str] | None = None,
) -> dict[str, float]:
    out: dict[str, float] = {}
    x1000 = x1000 or set()
    for label, r in readings.items():
        a = r.get(this_key)
        b = r.get(next_key)
        if a is None or b is None:
            continue
        diff = b - a
        if label in x1000:
            diff *= 1000.0
        out[label] = round(diff, 4)
    return out


def compute_solar(manual: ManualInputs, this_key: str, next_key: str) -> dict[str, float]:
    """Generation = next-month reading − this-month reading (per solar meter)."""
    return _reading_diff(manual.solar_readings, this_key, next_key)


def compute_common(manual: ManualInputs, this_key: str, next_key: str) -> dict[str, float]:
    """Common-area consumption = reading diff, ×1000 for the flagged panel meters."""
    return _reading_diff(manual.common_readings, this_key, next_key, manual.common_x1000)


def compute_vendor(manual: ManualInputs, this_key: str, next_key: str) -> dict[str, float]:
    """Vendor consumption = reading diff (one-month lag handled by the key choice)."""
    return _reading_diff(manual.vendor_readings, this_key, next_key)


# ---------------------------------------------------------------------------
# Overall energy balance (Step 8)
# ---------------------------------------------------------------------------
def compute_overall(sub: Subtotals, common_known: float | None, manual: ManualInputs) -> dict[str, float]:
    total = manual.total_units
    flats_ev = round(sub.eb_flats + sub.eb_ev, 2)
    ratna = sub.eb_ratnadeep
    computed_common = round(total - (flats_ev + ratna), 2) if total is not None else None
    gap = (
        round(computed_common - common_known, 2)
        if (computed_common is not None and common_known is not None)
        else None
    )
    return {
        "total_units": total,
        "flats_ev": flats_ev,
        "ratnadeep": ratna,
        "common_computed": computed_common,
        "common_known": common_known,
        "loss_units": gap,
        "loss_pct": round(gap / total * 100, 2) if (gap is not None and total) else None,
    }


# ---------------------------------------------------------------------------
# Water (Steps 9–10)
# ---------------------------------------------------------------------------
def compute_water(manual: ManualInputs, tariffs: config.Tariffs = config.DEFAULT_TARIFFS) -> dict[str, float]:
    days = calendar.monthrange(manual.period_month.year, manual.period_month.month)[1]
    slab = config.WATER_CAPACITY_KLD * days
    prev_slab = config.WATER_CAPACITY_PREV_KLD * days
    metro = manual.metro_water_kl
    tanker = manual.tanker_water_kl

    def slab_bill(usage: float | None, slab_kl: float) -> float | None:
        if usage is None:
            return None
        if usage < slab_kl:
            amt = usage * tariffs.water_in_slab
        else:
            amt = slab_kl * tariffs.water_in_slab + (usage - slab_kl) * tariffs.water_over_slab
        return round(amt + tariffs.water_fixed, 2)

    def old_slab_bill(usage: float | None) -> float | None:
        # Reproduces the FM's "Metro Old Slab Bill" formula EXACTLY (incl. its quirk):
        # the in-slab portion is charged on the CURRENT slab, but the over-slab
        # threshold uses the PREVIOUS slab.  =IF(m<prev, m*13.5, slab*13.5 + (m-prev)*54)+150
        if usage is None:
            return None
        if usage < prev_slab:
            amt = usage * tariffs.water_in_slab
        else:
            amt = slab * tariffs.water_in_slab + (usage - prev_slab) * tariffs.water_over_slab
        return round(amt + tariffs.water_fixed, 2)

    computed = slab_bill(metro, slab)
    old = old_slab_bill(metro)
    savings = round(old - computed, 2) if (old is not None and computed is not None) else None
    tanker_per_kl = (
        round(manual.tanker_water_bill / tanker, 2)
        if (manual.tanker_water_bill and tanker)
        else 0.0
    )
    return {
        "metro_kl": metro,
        "tanker_kl": tanker,
        "total_kl": round((metro or 0) + (tanker or 0), 2),
        "slab_kl": slab,
        "prev_slab_kl": prev_slab,
        "metro_bill_actual": manual.metro_water_bill,
        "tanker_bill_actual": manual.tanker_water_bill,
        "metro_computed_bill": computed,
        "metro_old_slab_bill": old,
        "savings": savings,
        "tanker_per_kl": tanker_per_kl,
        "water_late_fee": manual.water_late_fee,
        "eb_late_fee": manual.eb_late_fee,
    }


# ---------------------------------------------------------------------------
# Charges — Accountant allocation + Kotak split (Step 11)
# ---------------------------------------------------------------------------
def compute_charges(
    sub: Subtotals,
    vendor_total: float,
    manual: ManualInputs,
    tariffs: config.Tariffs = config.DEFAULT_TARIFFS,
) -> dict[str, float]:
    eb_bill = manual.electricity_bill
    diesel_bill = manual.diesel_bill
    flats_ev_bill = round((sub.eb_flats + sub.eb_ev) * tariffs.eb, 2)
    recon_gap = manual.recon_gap
    ratna_eb = round(sub.eb_ratnadeep * tariffs.eb, 2)
    ratna_dg = round(sub.dg_ratnadeep * tariffs.dg, 2)
    ratna_actual = round(ratna_eb + ratna_dg, 2)
    vendor_bill = round(vendor_total * tariffs.eb, 2)
    flats_diesel = round((sub.dg_flats + sub.dg_ev) * tariffs.dg, 2)

    lewa_elec = (
        round(eb_bill - flats_ev_bill - recon_gap - ratna_actual - vendor_bill, 2)
        if eb_bill is not None else None
    )
    lewa_diesel = round(diesel_bill - flats_diesel, 2) if diesel_bill is not None else None

    # Kotak settlement
    kotak_prepaid_elec = round(flats_ev_bill + recon_gap + flats_diesel, 2)
    kotak_util_elec = round(eb_bill - kotak_prepaid_elec, 2) if eb_bill is not None else None

    # r32–45 cross-check (second derivation of LEWA electricity)
    xcheck_lewa_elec = (
        round(eb_bill - (flats_ev_bill + recon_gap) - (ratna_actual + vendor_bill), 2)
        if eb_bill is not None else None
    )

    return {
        "electricity_bill": eb_bill,
        "diesel_bill": diesel_bill,
        "flats_ev_bill": flats_ev_bill,
        "recon_gap": recon_gap,
        "ratnadeep_eb_bill": ratna_eb,
        "ratnadeep_diesel_bill": ratna_dg,
        "ratnadeep_actual_bill": ratna_actual,
        "vendor_bill": vendor_bill,
        "lewa_electricity_bill": lewa_elec,
        "flats_diesel_bill": flats_diesel,
        "lewa_diesel_bill": lewa_diesel,
        "kotak_prepaid_electricity": kotak_prepaid_elec,
        "kotak_utilities_electricity": kotak_util_elec,
        "xcheck_lewa_electricity": xcheck_lewa_elec,
        "xcheck_ok": (
            lewa_elec is not None and xcheck_lewa_elec is not None
            and abs(lewa_elec - xcheck_lewa_elec) < 0.01
        ),
    }
