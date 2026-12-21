"""store & inventory — stock ledger, withdrawals, indents, receipts

Revision ID: 0047
Revises: 0046
Create Date: 2026-12-21

A department store (HK now, MEP next): items with a denormalized on_hand, an append-only
stock ledger (source of truth), withdrawal requests (stock out, HK→AFM/FM/CRM approve),
procurement indents (stock in, money via the `material` finance flow) and receipts/GRN
(stock in on MC approval). Society-scoped with RLS, mirroring the other engines.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0047"
down_revision: str | None = "0046"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TABLES = [
    "inventory_items",
    "inventory_stock_txns",
    "inventory_withdrawals",
    "inventory_withdrawal_lines",
    "inventory_indents",
    "inventory_indent_lines",
    "inventory_receipts",
    "inventory_receipt_lines",
]


def _scoped(*cols):
    return (
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        *cols,
    )


def _rls(table: str) -> None:
    op.create_index(f"ix_{table}_society_id", table, ["society_id"])
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")
    op.execute(
        f"""
        CREATE POLICY {table}_isolation ON {table}
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO {APP_ROLE};")


def upgrade() -> None:
    op.create_table(
        "inventory_items",
        *_scoped(
            sa.Column("code", sa.String(48), nullable=False),
            sa.Column("name", sa.String(160), nullable=False),
            sa.Column("unit", sa.String(16), nullable=False, server_default="nos"),
            sa.Column("category", sa.String(60), nullable=True),
            sa.Column("department", sa.String(40), nullable=False, server_default="HK"),
            sa.Column("on_hand", sa.Numeric(12, 2), nullable=False, server_default=sa.text("0")),
            sa.Column("reorder_level", sa.Numeric(12, 2), nullable=True),
            sa.Column("display_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
            sa.UniqueConstraint("society_id", "code", name="uq_inventory_item_code"),
        ),
    )

    op.create_table(
        "inventory_stock_txns",
        *_scoped(
            sa.Column("item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_items.id", ondelete="CASCADE"), nullable=False),
            sa.Column("delta", sa.Numeric(12, 2), nullable=False),
            sa.Column("kind", sa.String(24), nullable=False, server_default="adjustment"),
            sa.Column("balance_after", sa.Numeric(12, 2), nullable=False, server_default=sa.text("0")),
            sa.Column("ref_kind", sa.String(24), nullable=True),
            sa.Column("ref_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("actor", sa.String(120), nullable=True),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_stock_txns_item", "inventory_stock_txns", ["item_id"])

    op.create_table(
        "inventory_withdrawals",
        *_scoped(
            sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
            sa.Column("department", sa.String(40), nullable=False, server_default="HK"),
            sa.Column("purpose", sa.Text(), nullable=True),
            sa.Column("requested_by", sa.String(120), nullable=True),
            sa.Column("requested_role", sa.String(40), nullable=True),
            sa.Column("decided_by", sa.String(120), nullable=True),
            sa.Column("decided_role", sa.String(40), nullable=True),
            sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("decision_note", sa.Text(), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_withdrawals_status", "inventory_withdrawals", ["society_id", "status"])

    op.create_table(
        "inventory_withdrawal_lines",
        *_scoped(
            sa.Column("withdrawal_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_withdrawals.id", ondelete="CASCADE"), nullable=False),
            sa.Column("item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("qty", sa.Numeric(12, 2), nullable=False),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_withdrawal_lines_wd", "inventory_withdrawal_lines", ["withdrawal_id"])

    op.create_table(
        "inventory_indents",
        *_scoped(
            sa.Column("title", sa.String(200), nullable=False),
            sa.Column("status", sa.String(16), nullable=False, server_default="open"),
            sa.Column("department", sa.String(40), nullable=False, server_default="HK"),
            sa.Column("vendor", sa.String(160), nullable=True),
            sa.Column("est_amount", sa.Numeric(12, 2), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("raised_by", sa.String(120), nullable=True),
            sa.Column("raised_role", sa.String(40), nullable=True),
            sa.Column("payment_request_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("payment_requests.id", ondelete="SET NULL"), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_indents_status", "inventory_indents", ["society_id", "status"])

    op.create_table(
        "inventory_indent_lines",
        *_scoped(
            sa.Column("indent_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_indents.id", ondelete="CASCADE"), nullable=False),
            sa.Column("item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("qty", sa.Numeric(12, 2), nullable=False),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_indent_lines_ind", "inventory_indent_lines", ["indent_id"])

    op.create_table(
        "inventory_receipts",
        *_scoped(
            sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
            sa.Column("department", sa.String(40), nullable=False, server_default="HK"),
            sa.Column("indent_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_indents.id", ondelete="SET NULL"), nullable=True),
            sa.Column("vendor", sa.String(160), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("added_by", sa.String(120), nullable=True),
            sa.Column("added_role", sa.String(40), nullable=True),
            sa.Column("decided_by", sa.String(120), nullable=True),
            sa.Column("decided_role", sa.String(40), nullable=True),
            sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("decision_note", sa.Text(), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_receipts_status", "inventory_receipts", ["society_id", "status"])

    op.create_table(
        "inventory_receipt_lines",
        *_scoped(
            sa.Column("receipt_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_receipts.id", ondelete="CASCADE"), nullable=False),
            sa.Column("item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("qty", sa.Numeric(12, 2), nullable=False),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_inventory_receipt_lines_rc", "inventory_receipt_lines", ["receipt_id"])

    for t in TABLES:
        _rls(t)


def downgrade() -> None:
    for t in reversed(TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
        op.drop_table(t)
