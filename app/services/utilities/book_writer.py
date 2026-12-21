"""Exact-layout, FORMULA-DRIVEN XLSX export of a computed Monthly Utilities Book.

A drop-in for the FM's book: every *derived* cell is written as a live Excel
formula (Recon monthly = opening−closing+recharge, charge = EB×8.25+DG×40, gap,
SUMIF subtotals, Common ×1000, Water slab bill, the Charges allocation + Kotak
split + the LEWA cross-check), so MC can audit the whole formula chain and the
book recomputes in Excel/LibreOffice. Only the irreducible inputs — the parsed
per-meter EB/DG units, balances, recharges, the hand readings and the external
invoices — are written as values. Downloadable at any point (in-progress:
missing inputs are left blank; formulas simply evaluate to 0 until filled).

openpyxl is a lazy import so the dependency stays optional.

Sheets: Recon · EB Mthly · DG Mthly · Balances · Recharges · Solar · Common ·
Vendor · Overall · Water · Charges · Summary.
"""

from __future__ import annotations

import io
from datetime import date

from . import config
from .engine import BookResult

_HDR = "1F3A5F"
_SUB = "E8EEF5"
_OK = "C6EFCE"
_BAD = "FFC7CE"
_WARN = "FFF2CC"
_MONEY = "#,##0.00"
_UNITS = "#,##0.00"

# tariff constants written literally into formulas so the book is self-explaining
_EB = config.DEFAULT_TARIFFS.eb
_DG = config.DEFAULT_TARIFFS.dg
_WIN = config.DEFAULT_TARIFFS.water_in_slab
_WOVER = config.DEFAULT_TARIFFS.water_over_slab
_WFIX = config.DEFAULT_TARIFFS.water_fixed


def _mono(period: date) -> str:
    return period.strftime("%B-%Y")


def build_book(
    res: BookResult,
    meter_labels: dict[str, dict] | None = None,
    readings: dict[str, dict] | None = None,
    society_name: str = "Lansum Etania",
) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter as col

    labels = meter_labels or {}
    readings = readings or {}
    hdr_font = Font(bold=True, color="FFFFFF")
    hdr_fill = PatternFill("solid", fgColor=_HDR)
    sub_fill = PatternFill("solid", fgColor=_SUB)
    bold = Font(bold=True)
    center = Alignment(horizontal="center", vertical="center", wrap_text=True)
    thin = Side(style="thin", color="B0B8C4")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    mono = _mono(res.period_month)

    wb = Workbook()
    wb.remove(wb.active)

    def sheet(name, headers, widths=None):
        ws = wb.create_sheet(name)
        ws.append(headers)
        for ci, _ in enumerate(headers, start=1):
            c = ws.cell(1, ci)
            c.font, c.fill, c.alignment, c.border = hdr_font, hdr_fill, center, border
        if widths:
            for i, w in enumerate(widths, start=1):
                ws.column_dimensions[col(i)].width = w
        ws.freeze_panes = "A2"
        return ws

    def val(ws, r, c, v, fmt=_UNITS, b=False, fill=None):
        cell = ws.cell(r, c, None if v is None else float(v))
        cell.number_format, cell.border = fmt, border
        if b:
            cell.font = bold
        if fill:
            cell.fill = PatternFill("solid", fgColor=fill)
        return cell

    def formula(ws, r, c, f, fmt=_UNITS, b=False):
        cell = ws.cell(r, c, f)
        cell.number_format, cell.border = fmt, border
        if b:
            cell.font = bold
        return cell

    def txt(ws, r, c, v, b=False, fill=None):
        cell = ws.cell(r, c, v)
        cell.border = border
        if b:
            cell.font = bold
        if fill:
            cell.fill = PatternFill("solid", fgColor=fill)
        return cell

    flats_sorted = sorted(res.flats, key=lambda x: x.flat)

    # ---- Recon (the money sheet) — monthly/charge/gap are live formulas ----
    ws = sheet("Recon",
               ["Flat / Meter", "Class", f"EB Units ({mono})", f"DG Units ({mono})",
                "Opening \u20b9", "Closing \u20b9", "Recharge \u20b9",
                "Monthly Consumption \u20b9", "Charge \u20b9", "Gap \u20b9", "Remark", "Flags"],
               [16, 11, 13, 13, 12, 12, 12, 18, 16, 11, 30, 34])
    for i, fr in enumerate(flats_sorted):
        r = i + 2
        exc = getattr(fr, "exceptions", None) or []
        hard = any(e.get("severity") in ("integrity", "money") for e in exc)
        txt(ws, r, 1, fr.flat, b=True)
        txt(ws, r, 2, fr.classification)
        val(ws, r, 3, fr.eb_units, fill=_WARN if (fr.low_eb or exc) else None)
        val(ws, r, 4, fr.dg_units)
        val(ws, r, 5, fr.opening_balance, _MONEY)
        val(ws, r, 6, fr.closing_balance, _MONEY)
        val(ws, r, 7, fr.recharge_total, _MONEY)
        formula(ws, r, 8, f"=E{r}-F{r}+G{r}", _MONEY)            # monthly = open-close+recharge
        formula(ws, r, 9, f"=C{r}*{_EB}+D{r}*{_DG}", _MONEY)      # charge = EB*8.25 + DG*40
        formula(ws, r, 10, f"=I{r}-H{r}", _MONEY)                 # gap = charge - monthly
        txt(ws, r, 11, fr.eb_remark or fr.recharge_remark
            or ("LOW EB \u2014 occupancy?" if fr.low_eb else ""))
        txt(ws, r, 12, ("\u26a0 " if hard else "") + "; ".join(e.get("code", "") for e in exc))
    recon_last = len(flats_sorted) + 1

    # ---- EB Mthly / DG Mthly — SUMIF subtotals ----
    def units_sheet(name, attr):
        w = sheet(name, ["Meter", "Class", f"Units ({mono})"], [16, 13, 16])
        for i, fr in enumerate(flats_sorted):
            r = i + 2
            txt(w, r, 1, fr.flat)
            txt(w, r, 2, fr.classification)
            val(w, r, 3, getattr(fr, attr))
        last = len(flats_sorted) + 1
        cls, uc = f"B2:B{last}", f"C2:C{last}"
        rows = [
            ("TOTAL", f"=SUM({uc})"),
            ("Ratnadeep", f'=SUMIF({cls},"ratnadeep",{uc})'),
            ("Flats (incl. tower commons)",
             f'=SUMIF({cls},"flat",{uc})+SUMIF({cls},"xg_common",{uc})'),
            ("EV", f'=SUMIF({cls},"ev",{uc})'),
        ]
        base = last + 1
        for j, (lbl, f) in enumerate(rows):
            rr = base + j
            txt(w, rr, 1, lbl, b=True, fill=_SUB)
            txt(w, rr, 2, "", fill=_SUB)
            formula(w, rr, 3, f, _UNITS, b=True).fill = sub_fill
        return name, base  # base row of TOTAL

    eb_name, eb_base = units_sheet("EB Mthly", "eb_units")
    dg_name, dg_base = units_sheet("DG Mthly", "dg_units")
    # subtotal cell refs for cross-sheet formulas
    eb_total, eb_ratna = f"'{eb_name}'!C{eb_base}", f"'{eb_name}'!C{eb_base+1}"
    eb_flats, eb_ev = f"'{eb_name}'!C{eb_base+2}", f"'{eb_name}'!C{eb_base+3}"
    dg_ratna, dg_flats = f"'{dg_name}'!C{dg_base+1}", f"'{dg_name}'!C{dg_base+2}"
    dg_ev = f"'{dg_name}'!C{dg_base+3}"

    # ---- Balances ----
    ws = sheet("Balances", ["Meter", "Opening \u20b9", "Closing \u20b9", "Net \u0394 \u20b9"],
               [16, 14, 14, 14])
    for i, fr in enumerate(flats_sorted):
        r = i + 2
        txt(ws, r, 1, fr.flat)
        val(ws, r, 2, fr.opening_balance, _MONEY)
        val(ws, r, 3, fr.closing_balance, _MONEY)
        formula(ws, r, 4, f"=C{r}-B{r}", _MONEY)

    # ---- Recharges ----
    ws = sheet("Recharges", ["Flat", f"Recharge \u20b9 ({mono})", "Remark"], [16, 18, 30])
    rr = 2
    for fr in flats_sorted:
        if fr.classification not in ("flat", "ratnadeep"):
            continue
        txt(ws, rr, 1, fr.flat)
        val(ws, rr, 2, fr.recharge_total, _MONEY)
        txt(ws, rr, 3, fr.recharge_remark)
        rr += 1
    txt(ws, rr, 1, "TOTAL", b=True, fill=_SUB)
    formula(ws, rr, 2, f"=SUM(B2:B{rr-1})", _MONEY, b=True).fill = sub_fill

    # ---- hand-read meter sheets: consumption = (next-this)[*1000] live formula ----
    def reading_sheet(name, group, show_x1000=False):
        rd = readings.get(group, {})
        data = getattr(res, group if group != "common" else "common")
        # column layout: Meter | Section | This | Next | Consumption (| ×1000)
        hdrs = ["Meter", "Section", f"This ({mono})", "Next", "Consumption"]
        w = sheet(name, hdrs, [30, 16, 14, 14, 16])
        ordered = sorted(data.keys(), key=lambda c: labels.get(c, {}).get("order", 0))
        last = 1
        for i, code in enumerate(ordered):
            r = i + 2
            meta = labels.get(code, {})
            pair = rd.get(code, {})
            txt(w, r, 1, meta.get("label", code))
            txt(w, r, 2, meta.get("section", ""))
            val(w, r, 3, pair.get("this"))
            val(w, r, 4, pair.get("next"))
            mult = "*1000" if meta.get("x1000") else ""
            formula(w, r, 5, f"=(D{r}-C{r}){mult}", _UNITS)
            last = r
        base = last + 1
        txt(w, base, 1, "TOTAL", b=True, fill=_SUB)
        formula(w, base, 5, f"=SUM(E2:E{last})", _UNITS, b=True).fill = sub_fill
        return name, base

    sol_name, sol_base = reading_sheet("Solar", "solar")
    com_name, com_base = reading_sheet("Common", "common", show_x1000=True)
    ven_name, ven_base = reading_sheet("Vendor", "vendor")
    common_total_ref = f"'{com_name}'!E{com_base}"
    vendor_total_ref = f"'{ven_name}'!E{ven_base}"

    # ---- Overall — energy balance formulas ----
    ws = sheet("Overall", ["Component", "Units"], [46, 18])
    o = res.overall
    val(ws, 2, 1, None); txt(ws, 2, 1, "Total units (main HT)")
    val(ws, 2, 2, o.get("total_units"), _UNITS)              # B2 input
    txt(ws, 3, 1, "Flats + EV"); formula(ws, 3, 2, f"={eb_flats}+{eb_ev}", _UNITS)
    txt(ws, 4, 1, "Ratnadeep"); formula(ws, 4, 2, f"={eb_ratna}", _UNITS)
    txt(ws, 5, 1, "Common (computed = Total \u2212 Flats \u2212 Ratnadeep)")
    formula(ws, 5, 2, "=B2-(B3+B4)", _UNITS)
    txt(ws, 6, 1, "Common (known, from Common sheet)")
    formula(ws, 6, 2, f"={common_total_ref}", _UNITS)
    txt(ws, 7, 1, "Loss / unaccounted units", b=True)
    formula(ws, 7, 2, "=B5-B6", _UNITS, b=True)
    txt(ws, 8, 1, "Loss %", b=True)
    formula(ws, 8, 2, "=IF(B2=0,0,B7/B2*100)", "0.00", b=True)

    # ---- Water — slab bill formulas ----
    ws = sheet("Water", ["Item", "Value"], [48, 18])
    w = res.water
    days = (date(res.period_month.year + (res.period_month.month // 12),
                 (res.period_month.month % 12) + 1, 1) - res.period_month).days
    slab_kl = config.WATER_CAPACITY_KLD * days
    prev_kl = config.WATER_CAPACITY_PREV_KLD * days
    rows = [
        ("Metro water (KL)", "val", w.get("metro_kl"), _UNITS),            # B2
        ("Tanker water (KL)", "val", w.get("tanker_kl"), _UNITS),          # B3
        ("Total water (KL)", "f", "=B2+B3", _UNITS),                       # B4
        (f"Slab capacity (KL, {config.WATER_CAPACITY_KLD}/day \u00d7 {days})",
         "val", slab_kl, _UNITS),                                          # B5
        (f"Prev slab (KL, {config.WATER_CAPACITY_PREV_KLD}/day \u00d7 {days})",
         "val", prev_kl, _UNITS),                                          # B6
        ("Metro bill \u2014 actual \u20b9", "val", w.get("metro_bill_actual"), _MONEY),  # B7
        ("Metro bill \u2014 computed (slab) \u20b9", "f",
         f"=IF(B2<B5,B2*{_WIN},B5*{_WIN}+(B2-B5)*{_WOVER})+{_WFIX}", _MONEY),            # B8
        ("Metro bill \u2014 old slab \u20b9", "f",
         f"=IF(B2<B6,B2*{_WIN},B5*{_WIN}+(B2-B6)*{_WOVER})+{_WFIX}", _MONEY),            # B9
        ("Savings (old \u2212 computed) \u20b9", "f", "=B9-B8", _MONEY),                 # B10
        ("Tanker bill \u2014 actual \u20b9", "val", w.get("tanker_bill_actual"), _MONEY),# B11
        ("Tanker \u20b9 / KL", "f", "=IF(B3=0,0,B11/B3)", _MONEY),                        # B12
        ("Water late fee \u20b9", "val", w.get("water_late_fee"), _MONEY),
        ("EB late fee \u20b9", "val", w.get("eb_late_fee"), _MONEY),
    ]
    for i, (lbl, kind, v, fmt) in enumerate(rows):
        r = i + 2
        txt(ws, r, 1, lbl, b=kind == "f" and "Savings" in lbl)
        if kind == "val":
            val(ws, r, 2, v, fmt)
        else:
            formula(ws, r, 2, v, fmt)

    # ---- Charges (Accountant) — allocation + Kotak split + cross-check ----
    ws = sheet("Charges", ["Line", "Amount \u20b9"], [54, 18])
    ch = res.charges
    # B2 electricity bill, B3 diesel bill, B4 recon gap are inputs
    txt(ws, 2, 1, "Electricity bill (DISCOM) \u2014 input")
    val(ws, 2, 2, ch.get("electricity_bill"), _MONEY)
    txt(ws, 3, 1, "Diesel bill \u2014 input")
    val(ws, 3, 2, ch.get("diesel_bill"), _MONEY)
    txt(ws, 4, 1, "Recon gap carried \u2014 input")
    val(ws, 4, 2, ch.get("recon_gap"), _MONEY)
    txt(ws, 5, 1, "Flats + EV electricity (units \u00d7 \u20b9%.2f)" % _EB)
    formula(ws, 5, 2, f"=({eb_flats}+{eb_ev})*{_EB}", _MONEY)
    txt(ws, 6, 1, "Ratnadeep EB")
    formula(ws, 6, 2, f"={eb_ratna}*{_EB}", _MONEY)
    txt(ws, 7, 1, "Ratnadeep DG")
    formula(ws, 7, 2, f"={dg_ratna}*{_DG}", _MONEY)
    txt(ws, 8, 1, "Ratnadeep actual (EB+DG)")
    formula(ws, 8, 2, "=B6+B7", _MONEY)
    txt(ws, 9, 1, "Vendor electricity")
    formula(ws, 9, 2, f"={vendor_total_ref}*{_EB}", _MONEY)
    txt(ws, 10, 1, "LEWA electricity (residual)", b=True)
    formula(ws, 10, 2, "=B2-B5-B4-B8-B9", _MONEY, b=True)
    txt(ws, 11, 1, "Flats diesel")
    formula(ws, 11, 2, f"=({dg_flats}+{dg_ev})*{_DG}", _MONEY)
    txt(ws, 12, 1, "LEWA diesel (residual)", b=True)
    formula(ws, 12, 2, "=B3-B11", _MONEY, b=True)
    txt(ws, 13, 1, "Kotak Prepaid 3907 \u2014 electricity", b=True)
    formula(ws, 13, 2, "=B5+B4+B11", _MONEY, b=True)
    txt(ws, 14, 1, "Kotak Utilities 3945 \u2014 electricity", b=True)
    formula(ws, 14, 2, "=B2-B13", _MONEY, b=True)
    txt(ws, 15, 1, "Cross-check: LEWA elec two ways (should be 0)", b=True)
    formula(ws, 15, 2, "=B10-(B2-(B5+B4)-(B8+B9))", _MONEY, b=True)

    # ---- Summary ----
    ws = sheet("Summary", ["Check", "Value", "Status"], [38, 20, 12])
    txt(ws, 2, 1, f"{society_name} \u2014 Utilities Book {mono}", b=True)
    cc = res.crosschecks
    r = 3
    for lbl, key, fmt in (
        ("Recon gap total \u20b9 (\u22480)", "recon_gap_total", _MONEY),
        ("Overall loss units", "overall_loss", _UNITS),
        ("Charges cross-check", "charges_xcheck", None),
    ):
        info = cc.get(key, {})
        txt(ws, r, 1, lbl)
        if fmt:
            val(ws, r, 2, info.get("value"), fmt)
        else:
            txt(ws, r, 2, "")
        st = txt(ws, r, 3, "OK" if info.get("ok") else "CHECK", b=True,
                 fill=_OK if info.get("ok") else _BAD)
        r += 1

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
