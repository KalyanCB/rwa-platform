"""Parser for the monthly "Recharge History for All Customers" PDF.

Produces the per-flat recharge total the FM enters into the Recharges sheet, plus
the individual transactions (so the UI can flag cash / meter-swap entries for an
FM remark).

Table layout (verified against the real Nov-2026 PDF), 0-based column index:
    0 Sl.No | 1 Customer ID | 2 Customer Name | 3 Recharge Date | 4 Payment Mode
    5 Bank | 6 Cheque No | 7 Cheque Date | 8 Approval Code | 9 Receipt No
    10 Transaction ID | 11 Tax | 12 RC Amont | 13 Tot

``pdfplumber.extract_tables()`` drops ~1 row per page boundary (the row that wraps
across the page break). Those serials are recovered from the raw page text so the
per-flat totals are complete — the whole point, since these feed resident billing.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_NUM_TAIL_RE = re.compile(r"(-?\d[\d,]*\.\d{2})\s+-?\d[\d,]*(?:\.\d+)?\s*$")
_ROW_START_RE = re.compile(r"^(\d+)\s+([A-Za-z]{0,2}\d{2,4})\b")


class RechargeParseError(ValueError):
    pass


@dataclass
class RechargeTxn:
    sl: int
    flat: str
    amount: float
    payment_mode: str
    date: str = ""
    recovered: bool = False  # True if reconstructed from raw text (page-break row)


@dataclass
class RechargeResult:
    per_flat: dict[str, float]            # flat -> summed RC Amont
    txns: list[RechargeTxn]
    warnings: list[str] = field(default_factory=list)

    def cash_txns(self) -> list[RechargeTxn]:
        """Transactions whose payment mode mentions Cash (FM-remark candidates)."""
        return [t for t in self.txns if "cash" in (t.payment_mode or "").lower()]


def _to_float(s: str | None) -> float | None:
    if s is None:
        return None
    s = str(s).strip().replace(",", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _clean(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").replace("\n", " ")).strip()


def load_recharges(path) -> RechargeResult:
    """Parse the recharge PDF into per-flat totals + transactions.

    ``path`` may be a filesystem path, a file-like object, or raw ``bytes``.
    """
    import io

    import pdfplumber

    src = io.BytesIO(path) if isinstance(path, (bytes, bytearray)) else path

    txns: dict[int, RechargeTxn] = {}
    warnings: list[str] = []

    with pdfplumber.open(src) as pdf:
        page_texts: list[str] = []
        for pg in pdf.pages:
            page_texts.append(pg.extract_text() or "")
            for table in pg.extract_tables():
                for row in table:
                    if not row or not row[0]:
                        continue
                    sl_raw = str(row[0]).strip()
                    if not sl_raw.isdigit():
                        continue  # header or spill row
                    sl = int(sl_raw)
                    flat = _clean(row[1]) if len(row) > 1 else ""
                    amount = _to_float(row[12]) if len(row) > 12 else None
                    mode = _clean(row[4]) if len(row) > 4 else ""
                    date = _clean(row[3]) if len(row) > 3 else ""
                    if not flat or amount is None:
                        warnings.append(f"Sl {sl}: incomplete table row (flat={flat!r})")
                        continue
                    txns[sl] = RechargeTxn(sl, flat, amount, mode, date)

        # --- recover page-break rows missing from the table extraction -------
        if txns:
            lo, hi = min(txns), max(txns)
            missing = [n for n in range(lo, hi + 1) if n not in txns]
            if missing:
                _recover(missing, page_texts, txns, warnings)

    # --- aggregate per flat --------------------------------------------------
    per_flat: dict[str, float] = {}
    for t in txns.values():
        per_flat[t.flat] = round(per_flat.get(t.flat, 0.0) + t.amount, 2)

    return RechargeResult(per_flat=per_flat, txns=list(txns.values()), warnings=warnings)


def _recover(
    missing: list[int],
    page_texts: list[str],
    txns: dict[int, RechargeTxn],
    warnings: list[str],
) -> None:
    want = set(missing)
    for text in page_texts:
        if not want:
            break
        for line in text.splitlines():
            m = _ROW_START_RE.match(line)
            if not m:
                continue
            sl = int(m.group(1))
            if sl not in want:
                continue
            flat = m.group(2).strip()
            tail = _NUM_TAIL_RE.search(line)
            amount = _to_float(tail.group(1)) if tail else None
            if amount is None:
                warnings.append(f"Sl {sl}: could not recover amount from raw text")
                continue
            mode = "Cash" if re.search(r"\bcash\b", line, re.I) else ""
            txns[sl] = RechargeTxn(sl, flat, amount, mode, recovered=True)
            want.discard(sl)
    for sl in sorted(want):
        warnings.append(f"Sl {sl}: missing from both table and raw text")
