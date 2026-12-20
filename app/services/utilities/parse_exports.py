"""Parser for the prepaid-meter exports (EB / DG / Balance).

The exports arrive as ``.xls`` files that are really streamed OOXML (SpreadsheetML)
workbooks — ``openpyxl.load_workbook`` fails on them, so we parse the sheet XML
directly via ``zipfile`` + regex over the ``<row>`` elements.

Structure (verified against the real Nov-2026 files):
  - ``sharedStrings[0]`` identifies the parameter: "Wh Rec." (EB), "Wh Del." (DG),
    "Bal. Amount" (Balance).
  - Row 2 is the meter-code header: col A = "Recorded Date/Time", cols B.. = the
    561 meter codes (same order as the EB Mthly sheet: AG1, AG2, A101, …, G1904).
  - Data rows (from row 4) carry a timestamp string in col A ("dd/mm/yyyy HH:MM")
    and cumulative meter readings in cols B..

Two timestamp hazards handled here (see docs/fm-monthly-utilities-workflow.md):
  1. Some timestamp cells are written as corrupted Excel date-serials that do not
     decode, so we NEVER trust a numeric timestamp — we anchor on clean string runs.
  2. The numeric stretches are also missing ~29 readings, so we cannot count rows
     by index either. The reliable anchor is the row *after* the last clean
     "dd/mm/yyyy 23:45" string, which is the month-boundary 00:00 reading.
  Per-meter blank cells fall back to the previous non-blank reading in that column.
"""

from __future__ import annotations

import datetime as _dt
import re
import zipfile
from dataclasses import dataclass

from . import config

_COL_RE = re.compile(r"^([A-Z]+)")
_ROW_RE = re.compile(r"<row\b[^>]*\br=\"(\d+)\"[^>]*>(.*?)</row>", re.S)
_CELL_RE = re.compile(
    r"<c\b[^>]*\br=\"([A-Z]+)\d+\"(?P<attrs>[^>]*)>(?:<v>(.*?)</v>)?",
    re.S,
)
_T_ATTR_RE = re.compile(r'\bt="(\w+)"')
_SST_RE = re.compile(r"<t[^>]*>(.*?)</t>", re.S)

_SHEETML = "spreadsheetml"  # sanity marker


def _col_letter(cell_ref: str) -> str:
    m = _COL_RE.match(cell_ref)
    return m.group(1) if m else cell_ref


def _col_index(letters: str) -> int:
    """A->1, B->2, ... (1-based)."""
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - ord("A") + 1)
    return n


class ExportParseError(ValueError):
    """Raised when an export cannot be parsed or a boundary anchor is missing."""


@dataclass
class Export:
    """A parsed prepaid-meter export."""

    kind: str                       # "eb" | "dg" | "balance"
    param_name: str                 # raw sharedStrings[0]
    meter_codes: list[str]          # column order (index 0 == first meter column)
    _col_to_meter: dict[str, str]   # column letter -> meter code
    _rows: list[tuple[str | None, dict[str, float]]]  # (timestamp_str, {col: value})

    # -- boundary resolution --------------------------------------------------
    def _boundary_row_index(self, boundary: _dt.date) -> int:
        """Index into ``self._rows`` of the <boundary> 00:00 reading.

        Anchors on the row *after* the "dd/mm/yyyy 23:45" string of the previous
        day (robust to corrupted/renumbered numeric timestamp stretches). Falls
        back to an exact "01/mm/yyyy 00:00" string match.
        """
        prev_day = boundary - _dt.timedelta(days=1)
        anchor_2345 = f"{prev_day.strftime('%d/%m/%Y')} 23:45"
        exact_0000 = f"{boundary.strftime('%d/%m/%Y')} 00:00"
        exact_idx = None
        for i, (ts, _vals) in enumerate(self._rows):
            if ts is None:
                continue
            t = ts.strip()
            if t == anchor_2345:
                return i + 1
            if t == exact_0000 and exact_idx is None:
                exact_idx = i
        if exact_idx is not None:
            return exact_idx
        raise ExportParseError(
            f"{self.kind}: could not locate boundary {boundary.isoformat()} "
            f"(no '{anchor_2345}' or '{exact_0000}' timestamp row)"
        )

    def snapshot(self, boundary: _dt.date) -> dict[str, float]:
        """Cumulative reading per meter at <boundary> 00:00.

        Blank cells walk back to the previous non-blank reading in that column
        ("previous instance available" rule).
        """
        idx = self._boundary_row_index(boundary)
        out: dict[str, float] = {}
        for col, meter in self._col_to_meter.items():
            val = self._rows[idx][1].get(col)
            if val is None:
                # walk back to the previous non-blank reading in this column
                j = idx - 1
                while j >= 0 and self._rows[j][1].get(col) is None:
                    j -= 1
                if j >= 0:
                    val = self._rows[j][1].get(col)
            if val is not None:
                out[meter] = val
        return out

    def consumption(self, start: _dt.date, end: _dt.date) -> dict[str, float]:
        """Per-meter consumption over [start 00:00, end 00:00) = end − start."""
        a = self.snapshot(start)
        b = self.snapshot(end)
        out: dict[str, float] = {}
        for meter in self.meter_codes:
            if meter in a and meter in b:
                out[meter] = b[meter] - a[meter]
        return out

    @property
    def row_count(self) -> int:
        return len(self._rows)


def _detect_kind(param_name: str) -> str:
    p = (param_name or "")
    if config.PARAM_EB in p:
        return "eb"
    if config.PARAM_DG in p:
        return "dg"
    if config.PARAM_BALANCE in p:
        return "balance"
    raise ExportParseError(f"Unknown export parameter: {param_name!r}")


def load_export(path: str | bytes) -> Export:
    """Parse an EB/DG/Balance export file (path or raw bytes)."""
    src = _as_fileobj(path) if isinstance(path, (bytes, bytearray)) else path
    zf = zipfile.ZipFile(src)
    try:
        # shared strings (indexable)
        sst_xml = zf.read("xl/sharedStrings.xml").decode("utf-8", "replace")
        strings = [_unescape(s) for s in _SST_RE.findall(sst_xml)]
        if not strings:
            raise ExportParseError("empty sharedStrings")
        param_name = strings[0].strip()
        kind = _detect_kind(param_name)

        sheet_name = _first_sheet(zf)
        sheet_xml = zf.read(sheet_name).decode("utf-8", "replace")
    finally:
        zf.close()

    rows_raw = _ROW_RE.findall(sheet_xml)

    # --- header (row 2): column letter -> meter code -------------------------
    col_to_meter: dict[str, str] = {}
    meter_codes: list[str] = []
    for rnum, body in rows_raw:
        if rnum != "2":
            continue
        for cref, attrs, v in _CELL_RE.findall(body):
            col = _col_letter(cref)
            if col == "A":
                continue  # "Recorded Date/Time"
            if _is_shared(attrs) and v != "":
                code = strings[int(v)].strip()
                if code:
                    col_to_meter[col] = code
                    meter_codes.append(code)
        break

    if not meter_codes:
        raise ExportParseError("no meter-code header found on row 2")

    # --- data rows (row 4+) --------------------------------------------------
    rows: list[tuple[str | None, dict[str, float]]] = []
    for rnum, body in rows_raw:
        if int(rnum) < 4:
            continue
        ts: str | None = None
        vals: dict[str, float] = {}
        for cref, attrs, v in _CELL_RE.findall(body):
            col = _col_letter(cref)
            if col == "A":
                # timestamp: trust ONLY shared strings; numeric serials are corrupt
                if _is_shared(attrs) and v != "":
                    ts = strings[int(v)].strip()
                continue
            if v == "" or _is_shared(attrs):
                continue  # blank or (unexpected) text in a meter column
            try:
                vals[col] = float(v)
            except ValueError:
                continue
        rows.append((ts, vals))

    return Export(
        kind=kind,
        param_name=param_name,
        meter_codes=meter_codes,
        _col_to_meter=col_to_meter,
        _rows=rows,
    )


# --- small helpers -----------------------------------------------------------
def _is_shared(attrs: str) -> bool:
    m = _T_ATTR_RE.search(attrs or "")
    return bool(m and m.group(1) == "s")


def _first_sheet(zf: zipfile.ZipFile) -> str:
    names = [n for n in zf.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n)]
    if not names:
        raise ExportParseError("no worksheet found")
    return sorted(names)[0]


def _unescape(s: str) -> str:
    return (
        s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&apos;", "'")
    )


def _as_fileobj(b: bytes):
    import io
    return io.BytesIO(b)
