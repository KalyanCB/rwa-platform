"""Glue between persisted period state and the deterministic engine.

Two entry points:
  ingest_files(db, period, files)  — parse the 4 exports, persist per-meter
      primary values (EB/DG units, closing balance, recharge total) and the
      carry-forward opening balance (prior period's close, else snapshot).
  build_result(db, period)         — rebuild ManualInputs from the persisted
      flat_results + hand readings + scalar inputs, run the engine live, and
      return a BookResult (+ a JSON-serialisable preview).

Derived values (Recon monthly/charge/gap, subtotals, Overall, Water, Charges)
are recomputed on every preview/export so remark/override edits take effect
immediately; only primary parsed values are cached in utilities_flat_result.
"""

from __future__ import annotations

import datetime as _dt
from dataclasses import asdict
from uuid import UUID

from sqlalchemy import select

from app.models import (
    UtilitiesFlatResult, UtilitiesManualReading, UtilitiesMeter, UtilitiesPeriod,
)

from . import config, engine as E
from .parse_exports import load_export
from .parse_recharge import load_recharges


def _next_month(d: _dt.date) -> _dt.date:
    return _dt.date(d.year + 1, 1, 1) if d.month == 12 else _dt.date(d.year, d.month + 1, 1)


# ---------------------------------------------------------------------------
# Ingestion
# ---------------------------------------------------------------------------
def ingest_files(
    db, period: UtilitiesPeriod, *,
    eb_bytes: bytes, dg_bytes: bytes, balance_bytes: bytes, recharge_bytes: bytes,
) -> dict:
    """Parse all four exports and (re)persist the per-meter primary values.

    Opening balance carries forward from the prior period's stored closing; for
    the first-ever period it is snapshotted from the balance export at the
    month's 1st. Returns a summary (counts + warnings).
    """
    start = period.period_month
    end = _next_month(start)

    eb = load_export(eb_bytes)
    dg = load_export(dg_bytes)
    bal = load_export(balance_bytes)
    rc = load_recharges(recharge_bytes)

    eb_cons = eb.consumption(start, end)
    dg_cons = dg.consumption(start, end)
    close_bal = bal.snapshot(end)

    # carry-forward opening: prior period's stored closing, else snapshot at start
    prior = db.scalar(
        select(UtilitiesPeriod)
        .where(UtilitiesPeriod.society_id == period.society_id,
               UtilitiesPeriod.period_month < start)
        .order_by(UtilitiesPeriod.period_month.desc())
    )
    open_bal: dict[str, float] = {}
    if prior is not None:
        for fr in db.execute(
            select(UtilitiesFlatResult).where(UtilitiesFlatResult.period_id == prior.id)
        ).scalars():
            if fr.closing_balance is not None:
                open_bal[fr.flat] = float(fr.closing_balance)
    if not open_bal:
        open_bal = bal.snapshot(start)

    # union of every meter code seen across the exports (excluding dummies)
    codes = {c for c in (set(eb_cons) | set(dg_cons) | set(close_bal))
             if config.classify_meter(c) != "dummy"}

    existing = {
        fr.flat: fr for fr in db.execute(
            select(UtilitiesFlatResult).where(UtilitiesFlatResult.period_id == period.id)
        ).scalars()
    }
    for code in sorted(codes):
        cls = config.classify_meter(code)
        row = existing.get(code)
        vals = dict(
            classification=cls,
            eb_units=eb_cons.get(code),
            dg_units=dg_cons.get(code),
            opening_balance=open_bal.get(code),
            closing_balance=close_bal.get(code),
            recharge_total=rc.per_flat.get(code),
        )
        if row is None:
            db.add(UtilitiesFlatResult(
                society_id=period.society_id, period_id=period.id, flat=code, **vals))
        else:
            # keep FM edits (remarks/excludes/overrides live in period.inputs); refresh primaries
            row.classification = cls
            row.eb_units, row.dg_units = vals["eb_units"], vals["dg_units"]
            row.closing_balance = vals["closing_balance"]
            row.recharge_total = vals["recharge_total"]
            # opening only (re)set from carry-forward; never clobber an explicit override here
            row.opening_balance = vals["opening_balance"]
    # Surface Cash recharges for the FM to confirm (consider vs exclude). Cash is
    # almost never a plain collection: gateway-fail backend recharges (later
    # reversed as −Cash) and meter-swap carry-overs of an old meter's balance.
    # We persist the individual Cash rows so the Recharges screen can flag each
    # one and take the FM's include/exclude decision — never silently counted.
    cash_map: dict[str, list[dict]] = {}
    for t in rc.cash_txns():
        cash_map.setdefault(t.flat, []).append({
            "sl": t.sl,
            "amount": round(float(t.amount), 2),
            "date": t.date or "",
            "mode": t.payment_mode or "",
            "recovered": bool(t.recovered),
        })
    for lst in cash_map.values():
        lst.sort(key=lambda d: d["sl"])
    period.attrs = {**(period.attrs or {}), "cash_recharges": cash_map}

    db.flush()

    return {
        "meters": len(codes),
        "eb_meters": len(eb_cons),
        "dg_meters": len(dg_cons),
        "balance_meters": len(close_bal),
        "recharge_flats": len(rc.per_flat),
        "recharge_txns": len(rc.txns),
        "recharge_recovered": len(getattr(rc, "recovered", []) or []),
        "cash_txns": sum(len(v) for v in cash_map.values()),
        "cash_flats": len(cash_map),
        "opening_source": "carry_forward" if prior is not None else "snapshot",
        "warnings": list(rc.warnings or []),
    }


# ---------------------------------------------------------------------------
# Live recompute
# ---------------------------------------------------------------------------
def _manual_from_period(db, period: UtilitiesPeriod) -> E.ManualInputs:
    inp = period.inputs or {}

    # hand readings -> {meter_code: {"this": x, "next": y}}, + x1000 set
    meters = {
        m.code: m for m in db.execute(
            select(UtilitiesMeter).where(UtilitiesMeter.society_id == period.society_id)
        ).scalars()
    }
    common, vendor, solar, x1000 = {}, {}, {}, set()
    for r in db.execute(
        select(UtilitiesManualReading).where(UtilitiesManualReading.period_id == period.id)
    ).scalars():
        pair = {
            "this": float(r.reading_this) if r.reading_this is not None else None,
            "next": float(r.reading_next) if r.reading_next is not None else None,
        }
        if r.group == "common":
            common[r.meter_code] = pair
            if meters.get(r.meter_code) and meters[r.meter_code].x1000:
                x1000.add(r.meter_code)
        elif r.group == "vendor":
            vendor[r.meter_code] = pair
        elif r.group == "solar":
            solar[r.meter_code] = pair

    return E.ManualInputs(
        period_month=period.period_month,
        common_readings=common, vendor_readings=vendor, solar_readings=solar,
        common_x1000=x1000,
        total_units=inp.get("total_units"),
        recharge_excludes={k: float(v) for k, v in (inp.get("recharge_excludes") or {}).items()},
        recharge_remarks=inp.get("recharge_remarks") or {},
        balance_open_overrides={
            k: float(v) for k, v in (inp.get("balance_open_overrides") or {}).items()},
        occupancy_remarks=inp.get("occupancy_remarks") or {},
        metro_water_kl=inp.get("metro_water_kl"),
        tanker_water_kl=inp.get("tanker_water_kl"),
        metro_water_bill=inp.get("metro_water_bill"),
        tanker_water_bill=inp.get("tanker_water_bill"),
        water_late_fee=float(inp.get("water_late_fee") or 0.0),
        eb_late_fee=float(inp.get("eb_late_fee") or 0.0),
        electricity_bill=inp.get("electricity_bill"),
        diesel_bill=inp.get("diesel_bill"),
        recon_gap=float(inp.get("recon_gap") or 0.0),
    )


def build_result(db, period: UtilitiesPeriod) -> E.BookResult:
    """Run the engine over the persisted state. Safe on partial data (in-progress)."""
    manual = _manual_from_period(db, period)

    eb_cons, dg_cons, open_bal, close_bal, recharges = {}, {}, {}, {}, {}
    for fr in db.execute(
        select(UtilitiesFlatResult).where(UtilitiesFlatResult.period_id == period.id)
    ).scalars():
        if fr.eb_units is not None:
            eb_cons[fr.flat] = float(fr.eb_units)
        if fr.dg_units is not None:
            dg_cons[fr.flat] = float(fr.dg_units)
        if fr.opening_balance is not None:
            open_bal[fr.flat] = float(fr.opening_balance)
        if fr.closing_balance is not None:
            close_bal[fr.flat] = float(fr.closing_balance)
        if fr.recharge_total is not None:
            recharges[fr.flat] = float(fr.recharge_total)

    flats = E.compute_flat_rows(eb_cons, dg_cons, open_bal, close_bal, recharges, manual)

    # prior-month EB history (for stuck-zero / month-on-month flags) from the
    # carried-forward periods — the 1-2 months immediately before this one
    priors = db.execute(
        select(UtilitiesPeriod)
        .where(UtilitiesPeriod.society_id == period.society_id,
               UtilitiesPeriod.period_month < period.period_month)
        .order_by(UtilitiesPeriod.period_month.desc()).limit(2)
    ).scalars().all()
    prior_eb: list[dict[str, float]] = []
    for pp in priors:
        d: dict[str, float] = {}
        for fr in db.execute(
            select(UtilitiesFlatResult).where(UtilitiesFlatResult.period_id == pp.id)
        ).scalars():
            if fr.eb_units is not None:
                d[fr.flat] = float(fr.eb_units)
        prior_eb.append(d)
    E.compute_flat_exceptions(
        flats,
        prior_eb=prior_eb[0] if len(prior_eb) > 0 else None,
        prior_eb_2=prior_eb[1] if len(prior_eb) > 1 else None,
    )

    sub = E.compute_subtotals(eb_cons, dg_cons)
    solar = E.compute_solar(manual, "this", "next")
    common = E.compute_common(manual, "this", "next")
    vendor = E.compute_vendor(manual, "this", "next")
    common_total = round(sum(common.values()), 2)
    vendor_total = round(sum(vendor.values()), 2)
    overall = E.compute_overall(sub, common_total or None, manual)
    water = E.compute_water(manual)
    charges = E.compute_charges(sub, vendor_total, manual)

    # Cash-recharge confirmation: every Cash row must be explicitly considered or
    # excluded by the FM before the book is trustworthy (resident money).
    cash = (period.attrs or {}).get("cash_recharges") or {}
    decisions = (period.inputs or {}).get("recharge_cash_decisions") or {}
    cash_total = sum(len(v) for v in cash.values())
    cash_unconfirmed = 0
    for flat, txns in cash.items():
        fd = decisions.get(flat) or {}
        for t in txns:
            if str(t.get("sl")) not in fd:
                cash_unconfirmed += 1

    # cross-check flags surfaced to the UI (never silent)
    gap_sum = round(sum((r.gap or 0.0) for r in flats if r.classification == "flat"), 2)
    crosschecks = {
        "recon_gap_total": {"value": gap_sum, "ok": abs(gap_sum) < 1.0},
        "overall_loss": {
            "value": overall.get("loss_units"), "pct": overall.get("loss_pct"),
            "ok": (overall.get("loss_pct") is None or -2 <= (overall.get("loss_pct") or 0) <= 25),
        },
        "charges_xcheck": {"ok": charges.get("xcheck_ok", False)},
        "cash_confirmed": {
            "value": cash_unconfirmed, "total": cash_total,
            "ok": cash_unconfirmed == 0,
        },
        "flat_exceptions": {
            "value": sum(
                1 for r in flats
                if any(e["severity"] in ("integrity", "money") for e in r.exceptions)
            ),
            "ok": not any(
                e["severity"] in ("integrity", "money")
                for r in flats for e in r.exceptions
            ),
        },
    }

    return E.BookResult(
        period_month=period.period_month, flats=flats, subtotals=sub,
        solar=solar, common=common, common_total=common_total,
        vendor=vendor, vendor_total=vendor_total,
        overall=overall, water=water, charges=charges, crosschecks=crosschecks,
    )


# ---------------------------------------------------------------------------
# Serialisation (preview JSON + frozen snapshot)
# ---------------------------------------------------------------------------
def export_xlsx(db, period: UtilitiesPeriod, society_name: str = "Lansum Etania") -> bytes:
    """Build the formula-driven XLSX from the current (possibly partial) state."""
    from .book_writer import build_book

    res = build_result(db, period)
    meters = {
        m.code: {"label": m.label, "section": m.section, "x1000": m.x1000,
                 "order": m.display_order}
        for m in db.execute(
            select(UtilitiesMeter).where(UtilitiesMeter.society_id == period.society_id)
        ).scalars()
    }
    readings = {"common": {}, "vendor": {}, "solar": {}}
    for r in db.execute(
        select(UtilitiesManualReading).where(UtilitiesManualReading.period_id == period.id)
    ).scalars():
        if r.group in readings:
            readings[r.group][r.meter_code] = {
                "this": float(r.reading_this) if r.reading_this is not None else None,
                "next": float(r.reading_next) if r.reading_next is not None else None,
            }
    return build_book(res, meter_labels=meters, readings=readings, society_name=society_name)


def result_to_dict(res: E.BookResult) -> dict:
    return {
        "period_month": res.period_month.isoformat(),
        "flats": [asdict(r) for r in res.flats],
        "subtotals": asdict(res.subtotals),
        "solar": res.solar,
        "common": res.common,
        "common_total": res.common_total,
        "vendor": res.vendor,
        "vendor_total": res.vendor_total,
        "overall": res.overall,
        "water": res.water,
        "charges": res.charges,
        "crosschecks": res.crosschecks,
        "warnings": res.warnings,
    }
