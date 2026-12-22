"""Store & Inventory schemas."""
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel

UNITS = ("nos", "ltr", "kg", "packet", "set", "box", "roll", "pair", "mtr", "feet", "ml")


# ── Items ────────────────────────────────────────────────────────────────────
class ItemCreate(BaseModel):
    name: str
    code: str | None = None          # auto-slugged from name when omitted
    unit: str = "nos"
    category: str | None = None
    subcategory: str | None = None
    department: str = "HK"
    reorder_level: float | None = None
    opening_stock: float | None = None   # seeds an 'opening' ledger row when > 0
    display_order: int | None = None


class ItemUpdate(BaseModel):
    name: str | None = None
    unit: str | None = None
    category: str | None = None
    subcategory: str | None = None
    reorder_level: float | None = None
    display_order: int | None = None
    active: bool | None = None


class ItemOut(BaseModel):
    id: UUID
    code: str
    name: str
    unit: str
    category: str | None
    subcategory: str | None
    department: str
    on_hand: float
    reorder_level: float | None
    low: bool                        # on_hand <= reorder_level (when a level is set)
    display_order: int
    active: bool


class StockTxnOut(BaseModel):
    id: UUID
    item_id: UUID
    item_name: str | None = None
    delta: float
    kind: str
    balance_after: float
    ref_kind: str | None
    ref_id: UUID | None
    actor: str | None
    note: str | None
    at: datetime


# ── Lines (shared shape for withdrawal / indent / receipt) ────────────────────
class LineIn(BaseModel):
    item_id: UUID
    qty: float


class LineOut(BaseModel):
    id: UUID
    item_id: UUID
    item_name: str
    unit: str
    qty: float
    on_hand: float | None = None     # the item's current stock, for context on a request


# ── Withdrawals (stock OUT) ───────────────────────────────────────────────────
class WithdrawalCreate(BaseModel):
    purpose: str | None = None
    department: str = "HK"
    lines: list[LineIn]


class DecisionIn(BaseModel):
    note: str | None = None


class WithdrawalOut(BaseModel):
    id: UUID
    status: str
    department: str
    purpose: str | None
    requested_by: str | None
    requested_role: str | None
    decided_by: str | None
    decided_role: str | None
    decided_at: datetime | None
    decision_note: str | None
    created_at: datetime
    lines: list[LineOut] = []


# ── Indents (stock IN — money via the material finance flow) ──────────────────
class IndentCreate(BaseModel):
    title: str | None = None
    department: str = "HK"
    vendor: str | None = None
    est_amount: float | None = None
    notes: str | None = None
    lines: list[LineIn]


class IndentOut(BaseModel):
    id: UUID
    title: str
    status: str                      # local stores lifecycle: open|received|closed|cancelled
    department: str
    vendor: str | None
    est_amount: float | None
    notes: str | None
    raised_by: str | None
    raised_role: str | None
    payment_request_id: UUID | None
    payment_status: str | None = None   # live finance status (snapshot)
    payment_stage: str | None = None    # current finance stage label
    created_at: datetime
    lines: list[LineOut] = []


# ── Receipts / GRN (stock IN — MC approves → stock adds up) ───────────────────
class ReceiptCreate(BaseModel):
    department: str = "HK"
    indent_id: UUID | None = None
    vendor: str | None = None
    notes: str | None = None
    lines: list[LineIn]


class ReceiptOut(BaseModel):
    id: UUID
    status: str
    department: str
    indent_id: UUID | None
    vendor: str | None
    notes: str | None
    added_by: str | None
    added_role: str | None
    decided_by: str | None
    decided_role: str | None
    decided_at: datetime | None
    decision_note: str | None
    created_at: datetime
    lines: list[LineOut] = []


class InventorySummaryOut(BaseModel):
    items: int
    low_stock: int
    pending_withdrawals: int
    open_indents: int
    pending_receipts: int


# ── Insights (burn rate / depletion alerts) ──────────────────────────────────
class InsightItemOut(BaseModel):
    item_id: UUID
    name: str
    category: str | None
    subcategory: str | None
    unit: str
    on_hand: float
    consumed_30d: float          # units withdrawn in the last 30 days
    consumed_prev_30d: float     # the 30 days before that (for the trend)
    consumed_90d: float
    avg_daily: float             # mean daily burn over the window
    days_cover: float | None     # on_hand / avg_daily; None when there is no burn
    trend: str                   # accelerating | steady | slowing | idle
    status: str                  # out | depleting | watch | ok


class InventoryInsightsOut(BaseModel):
    window_days: int
    generated_at: datetime
    items: list[InsightItemOut]
    out_count: int
    depleting_count: int
    fast_burn_count: int


# ── Monthly consumption report (opening / added / consumed / closing) ──────────
class ConsumptionItemOut(BaseModel):
    item_id: UUID
    code: str
    name: str
    unit: str
    department: str
    category: str | None
    subcategory: str | None
    opening: float      # balance at the start of the month
    added: float        # Σ positive ledger movements in the month (receipts + positive adjustments)
    consumed: float     # Σ negative ledger movements in the month (withdrawals + negative adjustments)
    closing: float      # opening + added − consumed


class ConsumptionDeptOut(BaseModel):
    department: str
    items: list[ConsumptionItemOut]
    item_count: int


class InventoryConsumptionOut(BaseModel):
    month: str                       # "YYYY-MM"
    generated_at: datetime
    departments: list[ConsumptionDeptOut]
    item_count: int
