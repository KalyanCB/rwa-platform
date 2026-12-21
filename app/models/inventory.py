"""Store & Inventory — a stores ledger with two chains over a single source of truth.

The available stock of every item is the running sum of an append-only ledger
(inventory_stock_txn); nothing edits a quantity directly. Two chains move stock:

  • Withdrawal (stock OUT): an HK Supervisor requests items → AFM/FM/CRM approve →
    the approval posts negative ledger rows (issued).
  • Procurement (stock IN): AFM raises an Indent, which spins up a PaymentRequest on
    the existing `material` finance workflow (CRM quotes → MC approves → … in Payments).
    When the goods arrive, AFM/CRM log a Receipt (GRN) → MC approves → positive ledger
    rows (received).

Department-tagged (HK now, MEP next) so each store runs the same engine over its own items.
A denormalized `on_hand` is kept on the item for cheap board reads; the ledger is the audit.
"""
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SocietyScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class InventoryItem(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One stock item in a department's store (e.g. 'Wet Mop Rods', unit 'nos')."""

    __tablename__ = "inventory_items"
    __table_args__ = (UniqueConstraint("society_id", "code", name="uq_inventory_item_code"),)

    code: Mapped[str] = mapped_column(String(48), nullable=False)        # slug, unique per society
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    unit: Mapped[str] = mapped_column(String(16), nullable=False, default="nos")  # nos|ltr|kg|packet
    category: Mapped[str | None] = mapped_column(String(60), nullable=True)
    subcategory: Mapped[str | None] = mapped_column(String(60), nullable=True)
    department: Mapped[str] = mapped_column(String(40), nullable=False, default="HK")  # HK|MEP|…
    # denormalized current stock (running sum of the ledger); the ledger is the source of truth
    on_hand: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=0)
    reorder_level: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryStockTxn(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """One append-only movement of stock for an item. on_hand = sum(delta) over an item."""

    __tablename__ = "inventory_stock_txns"

    item_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_items.id", ondelete="CASCADE"), nullable=False
    )
    delta: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)          # +receipt / −withdrawal
    kind: Mapped[str] = mapped_column(String(24), nullable=False, default="adjustment")  # opening|withdrawal|receipt|adjustment
    balance_after: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=0)
    ref_kind: Mapped[str | None] = mapped_column(String(24), nullable=True)          # withdrawal|receipt
    ref_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    actor: Mapped[str | None] = mapped_column(String(120), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryWithdrawal(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A request to take items out of the store (stock OUT). HK Supervisor raises;
    any one of AFM/FM/CRM approves (→ issued) or rejects."""

    __tablename__ = "inventory_withdrawals"

    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")  # pending|approved|rejected
    department: Mapped[str] = mapped_column(String(40), nullable=False, default="HK")
    purpose: Mapped[str | None] = mapped_column(Text, nullable=True)
    requested_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    requested_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    decided_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    decided_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryWithdrawalLine(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    __tablename__ = "inventory_withdrawal_lines"

    withdrawal_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_withdrawals.id", ondelete="CASCADE"), nullable=False
    )
    item_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    qty: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryIndent(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """A purchase requisition (stock IN, money side). AFM raises it; it spins up a
    PaymentRequest on the `material` finance flow where CRM quotes and MC approves.
    Local lifecycle tracks the stores side: open → received → closed (or cancelled)."""

    __tablename__ = "inventory_indents"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")  # open|received|closed|cancelled
    department: Mapped[str] = mapped_column(String(40), nullable=False, default="HK")
    vendor: Mapped[str | None] = mapped_column(String(160), nullable=True)
    est_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    raised_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    raised_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # the money side lives in the finance engine; we hold the link + a status snapshot
    payment_request_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("payment_requests.id", ondelete="SET NULL"), nullable=True
    )
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryIndentLine(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    __tablename__ = "inventory_indent_lines"

    indent_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_indents.id", ondelete="CASCADE"), nullable=False
    )
    item_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    qty: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryReceipt(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    """Material arrival (GRN). AFM/CRM log received quantities (optionally against an
    indent); MC approves → the approval posts positive ledger rows (stock IN)."""

    __tablename__ = "inventory_receipts"

    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")  # pending|approved|rejected
    department: Mapped[str] = mapped_column(String(40), nullable=False, default="HK")
    indent_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_indents.id", ondelete="SET NULL"), nullable=True
    )
    vendor: Mapped[str | None] = mapped_column(String(160), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    added_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    added_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    decided_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    decided_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)


class InventoryReceiptLine(Base, UUIDPrimaryKeyMixin, TimestampMixin, SocietyScopedMixin):
    __tablename__ = "inventory_receipt_lines"

    receipt_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_receipts.id", ondelete="CASCADE"), nullable=False
    )
    item_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    qty: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    attrs: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
