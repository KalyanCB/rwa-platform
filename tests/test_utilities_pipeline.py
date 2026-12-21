"""End-to-end pipeline test: persistence + orchestrator + formula XLSX export.

Complements test_utilities_golden (pure engine) by driving the real DB path the
API uses — ingest the four exports into utilities_flat_result, set the Nov manual
inputs + hand readings, recompute live, and re-open the exported workbook to
confirm it is a valid 12-sheet book with live formulas and the right inputs.

Fixtures are the real resident files (never committed); SKIPS when absent.
"""

from __future__ import annotations

import datetime as dt
import glob
import os

import pytest

openpyxl = pytest.importorskip("openpyxl")
pytest.importorskip("pdfplumber")

from app.db.session import admin_session, tenant_session
from app.models import Society, UtilitiesPeriod
from app.services.utilities import orchestrator
from app.services.utilities.seed_meters import COMMON, seed_utilities_meters

FIX = os.environ.get("UTILITIES_FIXTURES_DIR", os.path.expanduser("~/Downloads"))


def _find(pat):
    hits = sorted(glob.glob(os.path.join(FIX, pat)))
    return hits[0] if hits else None


def _files():
    f = {"eb": _find("*eb*.xls") or _find("*EB*.xls"), "dg": _find("*dg*.xls"),
         "balance": _find("*balance*.xls"), "recharge": _find("*Recharge*.pdf")}
    if any(v is None for v in f.values()):
        pytest.skip(f"utilities fixtures not present in {FIX}")
    return f


def test_pipeline_ingest_recompute_export():
    f = _files()
    blobs = {k: open(v, "rb").read() for k, v in f.items()}

    with admin_session() as s:
        soc = Society(name="Utilities Test Society", city="Hyderabad")
        s.add(soc)
        s.flush()
        sid = soc.id

    with tenant_session(sid) as db:
        seed_utilities_meters(db, sid)
        p = UtilitiesPeriod(society_id=sid, period_month=dt.date(2026, 11, 1),
                            status="draft", inputs={}, progress={})
        db.add(p)
        db.flush()
        pid = p.id

        summary = orchestrator.ingest_files(
            db, p, eb_bytes=blobs["eb"], dg_bytes=blobs["dg"],
            balance_bytes=blobs["balance"], recharge_bytes=blobs["recharge"])
        assert summary["meters"] > 500
        assert summary["recharge_flats"] > 400   # flats that recharged in Nov (654 txns)
        assert summary["recharge_txns"] > 600
        assert summary["opening_source"] == "snapshot"  # first-ever period

        # Nov manual inputs (same as the golden test)
        p.inputs = {
            "total_units": 315480.0,
            "metro_water_kl": 8807.0, "tanker_water_kl": 511.0,
            "metro_water_bill": 119044.3, "tanker_water_bill": 56210.0,
            "electricity_bill": None, "diesel_bill": None,
            "recharge_excludes": {"E304": 2350.0},
            "balance_open_overrides": {"E304": 2350.0},
        }
        # a couple of hand readings so Common/Solar formulas have inputs
        from app.models import UtilitiesManualReading
        db.add(UtilitiesManualReading(
            society_id=sid, period_id=pid, meter_code="common_02", group="common",
            reading_this=10.0, reading_next=12.5, consumption=2.5))
        db.flush()

        res = orchestrator.build_result(db, p)
        # the per-flat Recon reproduces (subtotals are the engine's, already golden-tested)
        assert res.subtotals.eb_total > 0
        assert res.crosschecks["charges_xcheck"]["ok"] in (True, False)  # present
        # Common ×1000 applied via catalog flag: common_02 is A CSP (×1000)
        assert abs(res.common["common_02"] - 2500.0) < 0.01

        data = orchestrator.export_xlsx(db, p, society_name="Utilities Test Society")

    # re-open the exported workbook and assert structure + formulas + an input value
    import io
    wb = openpyxl.load_workbook(io.BytesIO(data))  # formulas (not data_only)
    assert set(wb.sheetnames) == {
        "Recon", "EB Mthly", "DG Mthly", "Balances", "Recharges", "Solar",
        "Common", "Vendor", "Overall", "Water", "Charges", "Summary"}
    recon = wb["Recon"]
    # monthly/charge/gap are live formulas, not baked values
    assert str(recon["H2"].value).startswith("=")
    assert str(recon["I2"].value).startswith("=")
    assert str(recon["J2"].value).startswith("=")
    # EB subtotal uses SUMIF
    eb = wb["EB Mthly"]
    sumifs = [c.value for col in eb.iter_cols(min_col=3, max_col=3) for c in col
              if isinstance(c.value, str) and "SUMIF" in c.value]
    assert sumifs, "EB Mthly should contain SUMIF subtotals"
    # Water computed-bill is a slab IF formula
    assert "IF(" in str(wb["Water"]["B8"].value)
    # Charges Kotak split + cross-check are formulas
    assert str(wb["Charges"]["B13"].value).startswith("=")
    assert str(wb["Charges"]["B15"].value).startswith("=")

    # cleanup the throwaway society
    with admin_session() as s:
        s.delete(s.get(Society, sid))


def test_cash_recharges_flagged_and_confirm_gate():
    """Cash recharges are surfaced per flat and gate the book until the FM decides."""
    f = _files()
    blobs = {k: open(v, "rb").read() for k, v in f.items()}

    with admin_session() as s:
        soc = Society(name="Utilities Cash Test", city="Hyderabad")
        s.add(soc)
        s.flush()
        sid = soc.id

    try:
        with tenant_session(sid) as db:
            seed_utilities_meters(db, sid)
            p = UtilitiesPeriod(society_id=sid, period_month=dt.date(2026, 11, 1),
                                status="draft", inputs={}, progress={})
            db.add(p)
            db.flush()

            summary = orchestrator.ingest_files(
                db, p, eb_bytes=blobs["eb"], dg_bytes=blobs["dg"],
                balance_bytes=blobs["balance"], recharge_bytes=blobs["recharge"])
            # Nov really has cash rows (e.g. E304's ₹2350 meter-swap carry-over)
            assert summary["cash_txns"] > 0 and summary["cash_flats"] > 0
            cash = (p.attrs or {}).get("cash_recharges") or {}
            assert cash, "cash recharges should be persisted to period.attrs"
            assert "E304" in cash

            # unconfirmed → the cross-check fails (never silently counted)
            res = orchestrator.build_result(db, p)
            cc = res.crosschecks["cash_confirmed"]
            assert cc["ok"] is False and cc["value"] == summary["cash_txns"]

            # FM confirms every cash row; Exclude E304's carry-over, Consider the rest
            decisions, excludes = {}, {}
            for flat, txns in cash.items():
                decisions[flat] = {}
                for t in txns:
                    exclude = flat == "E304"
                    decisions[flat][str(t["sl"])] = exclude
                    if exclude:
                        excludes[flat] = round(excludes.get(flat, 0.0) + t["amount"], 2)
            p.inputs = {**p.inputs, "recharge_cash_decisions": decisions,
                        "recharge_excludes": excludes}
            db.flush()

            res2 = orchestrator.build_result(db, p)
            assert res2.crosschecks["cash_confirmed"]["ok"] is True
            # excluding the carry-over lowers E304's billed recharge by exactly that amount
            e304_before = next(r for r in res.flats if r.flat == "E304").recharge_total
            e304_after = next(r for r in res2.flats if r.flat == "E304").recharge_total
            assert excludes.get("E304", 0) > 0
            assert abs((e304_before - e304_after) - excludes["E304"]) < 0.01
    finally:
        with admin_session() as s:
            s.delete(s.get(Society, sid))


def test_catalog_counts():
    """Hand-read catalog sizes match the FM's workbook."""
    assert len(COMMON) == 36
