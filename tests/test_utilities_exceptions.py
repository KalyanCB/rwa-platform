"""Pure unit tests for the per-flat EB/DG exception engine (no DB, no fixtures)."""

from __future__ import annotations

from app.services.utilities.engine import FlatRow, compute_flat_exceptions


def _row(flat, eb, dg=1.0, close=1000.0, gap=0.0):
    return FlatRow(
        flat=flat, classification="flat", eb_units=eb, dg_units=dg,
        opening_balance=5000.0, closing_balance=close, recharge_total=0.0, gap=gap,
    )


def _codes(row):
    return {e["code"] for e in row.exceptions}


def test_integrity_and_money_flags():
    rows = [
        _row("A1", eb=-5.0),                 # eb reversed
        _row("A2", eb=300.0, dg=-2.0),       # dg reversed
        _row("A3", eb=300.0, gap=120.0),     # recon gap > ₹20
        _row("A4", eb=300.0, close=-40.0),   # wallet overdrawn
        _row("A5", eb=300.0, gap=5.0),       # clean — no flags
    ]
    compute_flat_exceptions(rows)
    by = {r.flat: _codes(r) for r in rows}
    assert "eb_reversed" in by["A1"]
    assert "dg_reversed" in by["A2"]
    assert "recon_gap" in by["A3"]
    assert "wallet_overdrawn" in by["A4"]
    assert by["A5"] == set()


def test_occupancy_tiers():
    rows = [_row("Z", eb=0.0), _row("L", eb=40.0), _row("N", eb=300.0)]
    compute_flat_exceptions(rows)  # no prior history
    by = {r.flat: _codes(r) for r in rows}
    assert by["Z"] == {"zero_draw"}      # zero, no prior → occupancy, not meter-fault
    assert by["L"] == {"low_draw"}
    assert by["N"] == set()


def test_stuck_and_dropped_to_zero():
    rows = [_row("S", eb=0.0), _row("D", eb=0.0)]
    # S: zero again after being zero last month but real use two months ago → stuck
    # D: zero now after real use last month → dropped-to-zero
    compute_flat_exceptions(
        rows,
        prior_eb={"S": 0.0, "D": 350.0},
        prior_eb_2={"S": 400.0, "D": 360.0},
    )
    by = {r.flat: _codes(r) for r in rows}
    assert "stuck_zero" in by["S"] and "zero_draw" not in by["S"]
    assert "dropped_to_zero" in by["D"] and "zero_draw" not in by["D"]


def test_month_on_month_swing():
    rows = [_row("UP", eb=400.0), _row("DN", eb=100.0), _row("FLAT", eb=330.0)]
    compute_flat_exceptions(rows, prior_eb={"UP": 100.0, "DN": 400.0, "FLAT": 320.0})
    by = {r.flat: _codes(r) for r in rows}
    assert "mom_spike" in by["UP"]   # +300%
    assert "mom_drop" in by["DN"]    # −75%
    assert by["FLAT"] == set()       # ~flat month-on-month


def test_non_flat_meters_skipped():
    row = FlatRow(flat="EG5", classification="ratnadeep", eb_units=0.0, dg_units=0.0,
                  opening_balance=None, closing_balance=None, recharge_total=0.0)
    compute_flat_exceptions([row])
    assert row.exceptions == []
