"""Golden-master test for the Monthly Utilities Book engine.

Proves the deterministic engine reproduces the FM's real November-2026 book to
the penny, across every sheet. This is the safety gate that makes the tool
trustworthy for resident money — if the arithmetic ever drifts, this fails.

Fixtures are the REAL resident-data files, which must NEVER be committed. They
are read from ``UTILITIES_FIXTURES_DIR`` (default ~/Downloads). The test SKIPS
cleanly when they are absent (e.g. in CI), so it only runs where an operator has
the files locally.

Known Nov-2026 manual inputs encoded here (what the FM/Accountant entered):
  - E304 meter-swap: exclude ₹2,350 cash carry-over from recharges; opening
    balance overridden to the ₹2,350 carry-over.
  - Water: Metro 8,807 KL / Tanker 511 KL; Metro bill ₹1,19,044.30 / Tanker ₹56,210.
  - Overall: Total units 3,15,480; Common-known 87,831.06 (= Common sheet total).
Opening balances use the book's own carry-forward column (prior month's close),
mirroring production where month N opening = month N-1 stored closing.
"""

from __future__ import annotations

import datetime as dt
import glob
import os

import pytest

openpyxl = pytest.importorskip("openpyxl")
pytest.importorskip("pdfplumber")

from app.services.utilities import config, engine as E
from app.services.utilities.parse_exports import load_export
from app.services.utilities.parse_recharge import load_recharges

FIX = os.environ.get("UTILITIES_FIXTURES_DIR", os.path.expanduser("~/Downloads"))


def _find(pattern: str) -> str | None:
    hits = sorted(glob.glob(os.path.join(FIX, pattern)))
    return hits[0] if hits else None


def _fixtures():
    files = {
        "eb": _find("*eb*.xls") or _find("*EB*.xls"),
        "dg": _find("*dg*.xls"),
        "bal": _find("*balance*.xls"),
        "pdf": _find("*Recharge*.pdf"),
        "book": _find("*Utilites*November*.xlsx") or _find("*Utilities*November*.xlsx"),
    }
    if any(v is None for v in files.values()):
        pytest.skip(f"Utilities fixtures not present in {FIX} (resident data, not committed)")
    return files


@pytest.fixture(scope="module")
def ctx():
    f = _fixtures()
    eb = load_export(f["eb"])
    dg = load_export(f["dg"])
    bal = load_export(f["bal"])
    rc = load_recharges(f["pdf"])
    book = openpyxl.load_workbook(f["book"], data_only=True)
    s, n = dt.date(2026, 11, 1), dt.date(2026, 12, 1)
    eb_c, dg_c = eb.consumption(s, n), dg.consumption(s, n)
    close_bal = bal.snapshot(n)
    # opening = prior-month carry-forward = book's Balances col W (01/11)
    bals = book["Balances"]
    open_cf = {}
    for r in range(2, 590):
        code = bals.cell(r, 1).value
        if code is None:
            continue
        v = bals.cell(r, 23).value
        if isinstance(v, (int, float)):
            open_cf[str(code).strip()] = v
    manual = E.ManualInputs(
        period_month=s,
        recharge_excludes={"E304": 2350.0},
        balance_open_overrides={"E304": 2350.0},
        total_units=315480.0,
        common_known_units=book["Common"].cell(66, 7).value,
        metro_water_kl=8807.0, tanker_water_kl=511.0,
        metro_water_bill=119044.3, tanker_water_bill=56210.0,
    )
    return dict(eb=eb, dg=dg, bal=bal, rc=rc, book=book, eb_c=eb_c, dg_c=dg_c,
               open_cf=open_cf, close_bal=close_bal, manual=manual, s=s, n=n)


def _close(a, b, tol=0.01):
    return a is not None and b is not None and abs(a - b) <= tol


def test_exports_per_meter(ctx):
    """EB/DG consumption + closing balance match the book per meter (0.0000)."""
    book = ctx["book"]
    ebm, dgm, bals = book["EB Mthly"], book["DG Mthly"], book["Balances"]
    for sheet, mine, col in ((ebm, ctx["eb_c"], 33), (dgm, ctx["dg_c"], 33)):
        for r in range(2, 562):
            code = sheet.cell(r, 1).value
            if code is None:
                continue
            code = str(code).strip()
            bk = sheet.cell(r, col).value
            if isinstance(bk, (int, float)) and code in mine:
                assert _close(bk, mine[code]), f"{sheet.title} {code}: {bk} vs {mine[code]}"
    for r in range(2, 590):
        code = bals.cell(r, 1).value
        if code is None:
            continue
        code = str(code).strip()
        bk = bals.cell(r, 24).value  # col X = 01/12 close
        if isinstance(bk, (int, float)) and code in ctx["close_bal"]:
            assert _close(bk, ctx["close_bal"][code]), f"Balance {code}: {bk} vs {ctx['close_bal'][code]}"


def test_recharges(ctx):
    """Per-flat recharge totals match the book (E304 carry-over excluded)."""
    per = dict(ctx["rc"].per_flat)
    per["E304"] = round(per["E304"] - 2350.0, 2)  # FM meter-swap exclude
    rc_sheet = ctx["book"]["Recharges"]
    for r in range(2, 655):
        flat = rc_sheet.cell(r, 1).value
        if flat is None:
            continue
        flat = str(flat).strip()
        if flat.lower() in ("total", "grand total", ""):
            continue
        bk = rc_sheet.cell(r, 22).value or 0  # col V = Nov
        if isinstance(bk, (int, float)):
            assert _close(bk, per.get(flat, 0.0)), f"Recharge {flat}: {bk} vs {per.get(flat)}"


def test_subtotals(ctx):
    sub = E.compute_subtotals(ctx["eb_c"], ctx["dg_c"])
    ebm, dgm = ctx["book"]["EB Mthly"], ctx["book"]["DG Mthly"]
    assert _close(sub.eb_total, ebm.cell(563, 33).value)
    assert _close(sub.eb_ratnadeep, ebm.cell(564, 33).value)
    assert _close(sub.eb_flats, ebm.cell(565, 33).value)
    assert _close(sub.eb_ev, ebm.cell(566, 33).value)
    assert _close(sub.dg_total, dgm.cell(562, 33).value)
    assert _close(sub.dg_ratnadeep, dgm.cell(563, 33).value)
    assert _close(sub.dg_flats, dgm.cell(564, 33).value)


def test_recon_flats(ctx):
    """All 530 resident flats: monthly consumption, charge, gap reproduce exactly."""
    rows = E.compute_flat_rows(
        ctx["eb_c"], ctx["dg_c"], ctx["open_cf"], ctx["close_bal"],
        ctx["rc"].per_flat, ctx["manual"],
    )
    by = {r.flat: r for r in rows}
    rec = ctx["book"]["Recon"]
    n = 0
    for r in range(3, 566):
        flat = rec.cell(r, 1).value
        if flat is None:
            continue
        flat = str(flat).strip()
        row = by.get(flat)
        if not row or config.classify_meter(flat) != "flat":
            continue
        n += 1
        bF, bJ, bK = rec.cell(r, 6).value, rec.cell(r, 10).value, rec.cell(r, 11).value
        if isinstance(bF, (int, float)):
            assert _close(bF, row.monthly_consumption), f"Recon F {flat}: {bF} vs {row.monthly_consumption}"
        if isinstance(bJ, (int, float)):
            assert _close(bJ, row.charge), f"Recon charge {flat}: {bJ} vs {row.charge}"
        if isinstance(bK, (int, float)):
            assert _close(bK, row.gap), f"Recon gap {flat}: {bK} vs {row.gap}"
    assert n >= 500, f"expected ~530 resident flats, compared {n}"


def test_overall(ctx):
    sub = E.compute_subtotals(ctx["eb_c"], ctx["dg_c"])
    ov = E.compute_overall(sub, ctx["manual"].common_known_units, ctx["manual"])
    O = ctx["book"]["Overall"]
    assert _close(ov["flats_ev"], O.cell(3, 21).value)
    assert _close(ov["ratnadeep"], O.cell(4, 21).value)
    assert _close(ov["common_computed"], O.cell(5, 21).value)
    assert _close(ov["common_known"], O.cell(6, 21).value)


def test_water(ctx):
    w = E.compute_water(ctx["manual"])
    B = ctx["book"]["Bills & LateFees"]
    assert _close(w["metro_computed_bill"], B.cell(4, 45).value)
    assert _close(w["metro_old_slab_bill"], B.cell(5, 45).value)
    assert _close(w["savings"], B.cell(6, 45).value)
    assert _close(w["tanker_per_kl"], B.cell(7, 45).value, tol=0.1)


def test_charges_october(ctx):
    """Charges allocation reproduces the last fully-filled column (October)."""
    book = ctx["book"]
    ebm, dgm, C = book["EB Mthly"], book["DG Mthly"], book["Charges"]
    oct_sub = E.Subtotals(
        eb_total=0, eb_ratnadeep=ebm.cell(564, 32).value, eb_flats=ebm.cell(565, 32).value,
        eb_ev=ebm.cell(566, 32).value, dg_total=0, dg_ratnadeep=dgm.cell(563, 32).value,
        dg_flats=dgm.cell(564, 32).value, dg_ev=dgm.cell(565, 32).value,
    )
    octm = E.ManualInputs(
        period_month=dt.date(2026, 10, 1),
        electricity_bill=C.cell(2, 6).value, diesel_bill=C.cell(3, 6).value,
        recon_gap=C.cell(8, 6).value,
    )
    vend_oct = book["Vendor bills"].cell(35, 25).value  # Y35 = Oct vendor total
    ch = E.compute_charges(oct_sub, vend_oct, octm)
    assert _close(ch["flats_ev_bill"], C.cell(7, 6).value)
    assert _close(ch["ratnadeep_actual_bill"], C.cell(10, 6).value)
    assert _close(ch["vendor_bill"], C.cell(11, 6).value)
    assert _close(ch["lewa_electricity_bill"], C.cell(12, 6).value)
    assert _close(ch["flats_diesel_bill"], C.cell(13, 6).value)
    assert _close(ch["lewa_diesel_bill"], C.cell(15, 6).value)
    assert _close(ch["kotak_prepaid_electricity"], C.cell(26, 6).value)
    assert _close(ch["kotak_utilities_electricity"], C.cell(27, 6).value)
    assert ch["xcheck_ok"] is True


def test_common_x1000(ctx):
    """Common-area consumption incl. the ×1000 panel rule reproduces exactly."""
    com = ctx["book"]["Common"]
    X1000_ROWS = {44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 57, 67, 69, 79}
    readings, x1000 = {}, set()
    for cons_r in list(range(44, 66)) + list(range(67, 81)):
        rr = cons_r - 42
        key = f"r{cons_r}"
        readings[key] = {"this": com.cell(rr, 7).value, "next": com.cell(rr, 8).value}
        if cons_r in X1000_ROWS:
            x1000.add(key)
    m = E.ManualInputs(period_month=ctx["s"], common_readings=readings, common_x1000=x1000)
    cc = E.compute_common(m, "this", "next")
    for cons_r in list(range(44, 66)) + list(range(67, 81)):
        bk = com.cell(cons_r, 7).value
        mine = cc.get(f"r{cons_r}")
        if isinstance(bk, (int, float)) and mine is not None:
            assert _close(bk, mine), f"Common r{cons_r}: {bk} vs {mine}"
