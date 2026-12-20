"""Monthly Utilities Book — period, meter catalog, source files, per-flat results,
hand-read readings, and frozen snapshot. Society-scoped RLS, same pattern as the
other tenant tables.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0045"
down_revision: str | None = "0044"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TABLES = [
    "utilities_period",
    "utilities_meter",
    "utilities_source_file",
    "utilities_flat_result",
    "utilities_manual_reading",
    "utilities_computed",
]


def _common():
    return [
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
    ]


def _period_fk():
    return sa.Column("period_id", postgresql.UUID(as_uuid=True),
                     sa.ForeignKey("utilities_period.id", ondelete="CASCADE"), nullable=False)


def _enable_rls(table: str) -> None:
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
        "utilities_period",
        *_common(),
        sa.Column("period_month", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="draft"),
        sa.Column("inputs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("progress", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("finalized_by", sa.String(length=80), nullable=True),
        sa.Column("finalized_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "period_month", name="uq_utilities_period_month"),
    )

    op.create_table(
        "utilities_meter",
        *_common(),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("group", sa.String(length=16), nullable=False),
        sa.Column("section", sa.String(length=40), nullable=True),
        sa.Column("label", sa.String(length=160), nullable=False),
        sa.Column("x1000", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "code", name="uq_utilities_meter_code"),
    )

    op.create_table(
        "utilities_source_file",
        *_common(),
        _period_fk(),
        sa.Column("kind", sa.String(length=12), nullable=False),
        sa.Column("storage_key", sa.String(length=120), nullable=False),
        sa.Column("original_name", sa.String(length=255), nullable=True),
        sa.Column("parsed_ok", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("row_count", sa.Integer(), nullable=True),
        sa.Column("meter_count", sa.Integer(), nullable=True),
        sa.Column("uploaded_by", sa.String(length=80), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "period_id", "kind", name="uq_utilities_file_kind"),
    )

    op.create_table(
        "utilities_flat_result",
        *_common(),
        _period_fk(),
        sa.Column("flat", sa.String(length=40), nullable=False),
        sa.Column("classification", sa.String(length=16), nullable=False),
        sa.Column("eb_units", sa.Numeric(16, 3), nullable=True),
        sa.Column("dg_units", sa.Numeric(16, 3), nullable=True),
        sa.Column("opening_balance", sa.Numeric(16, 2), nullable=True),
        sa.Column("closing_balance", sa.Numeric(16, 2), nullable=True),
        sa.Column("recharge_total", sa.Numeric(16, 2), nullable=True),
        sa.Column("recharge_excluded", sa.Numeric(16, 2), nullable=True),
        sa.Column("balance_override", sa.Numeric(16, 2), nullable=True),
        sa.Column("monthly_consumption", sa.Numeric(16, 2), nullable=True),
        sa.Column("charge", sa.Numeric(16, 2), nullable=True),
        sa.Column("gap", sa.Numeric(16, 2), nullable=True),
        sa.Column("recharge_remark", sa.Text(), nullable=True),
        sa.Column("eb_remark", sa.Text(), nullable=True),
        sa.Column("low_eb", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.UniqueConstraint("society_id", "period_id", "flat", name="uq_utilities_flat"),
    )

    op.create_table(
        "utilities_manual_reading",
        *_common(),
        _period_fk(),
        sa.Column("meter_code", sa.String(length=40), nullable=False),
        sa.Column("group", sa.String(length=16), nullable=False),
        sa.Column("reading_this", sa.Numeric(16, 3), nullable=True),
        sa.Column("reading_next", sa.Numeric(16, 3), nullable=True),
        sa.Column("consumption", sa.Numeric(16, 3), nullable=True),
        sa.Column("entered_by", sa.String(length=80), nullable=True),
        sa.UniqueConstraint("society_id", "period_id", "meter_code", name="uq_utilities_reading"),
    )

    op.create_table(
        "utilities_computed",
        *_common(),
        _period_fk(),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("computed_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("society_id", "period_id", name="uq_utilities_computed"),
    )

    for t in ("utilities_source_file", "utilities_flat_result",
              "utilities_manual_reading", "utilities_computed"):
        op.create_index(f"ix_{t}_period_id", t, ["period_id"])
    op.create_index("ix_utilities_period_society", "utilities_period", ["society_id"])
    op.create_index("ix_utilities_meter_society", "utilities_meter", ["society_id"])

    for t in TABLES:
        _enable_rls(t)


def downgrade() -> None:
    for t in reversed(TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
    for t in ("utilities_source_file", "utilities_flat_result",
              "utilities_manual_reading", "utilities_computed"):
        op.drop_index(f"ix_{t}_period_id", table_name=t)
    op.drop_index("ix_utilities_period_society", table_name="utilities_period")
    op.drop_index("ix_utilities_meter_society", table_name="utilities_meter")
    for t in reversed(TABLES):
        op.drop_table(t)
