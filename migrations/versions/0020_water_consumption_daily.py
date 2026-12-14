"""water_consumption_daily — persisted daily water balance

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-14

A frozen daily consumption record, computed from the up-to-06:30 (IST) level
readings. One row per (society, water-day): the water-day D runs from D 06:30
to D+1 06:30 IST. Consumption = opening stock + inflow (Manjeera + Borewell +
Tanker received in the window) - closing stock, over the in-scope tanks
(municipal + raw + treated + fire + emergency). Readings are append-only, so a
day can be recomputed/upserted; `complete` marks whether every in-scope tank
had a boundary reading near both ends.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def upgrade() -> None:
    op.create_table(
        "water_consumption_daily",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),  # opening day D; window = D 06:30 -> D+1 06:30 IST
        sa.Column("t0", sa.DateTime(timezone=True), nullable=False),
        sa.Column("t1", sa.DateTime(timezone=True), nullable=False),
        sa.Column("opening_kl", sa.Numeric(14, 3), nullable=True),
        sa.Column("closing_kl", sa.Numeric(14, 3), nullable=True),
        sa.Column("inflow_manjeera", sa.Numeric(14, 3), nullable=False, server_default=sa.text("0")),
        sa.Column("inflow_borewell", sa.Numeric(14, 3), nullable=False, server_default=sa.text("0")),
        sa.Column("inflow_tanker", sa.Numeric(14, 3), nullable=False, server_default=sa.text("0")),
        sa.Column("inflow_total", sa.Numeric(14, 3), nullable=False, server_default=sa.text("0")),
        sa.Column("consumption_kl", sa.Numeric(14, 3), nullable=True),
        sa.Column("opening_complete", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("closing_complete", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("computed_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        # per-service opening/closing, scope services, and missing-tank lists for the UI
        sa.Column("detail", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "day", name="uq_water_consumption_society_day"),
    )
    op.create_index("ix_water_consumption_society_id", "water_consumption_daily", ["society_id"])
    op.execute("ALTER TABLE water_consumption_daily ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE water_consumption_daily FORCE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY water_consumption_daily_isolation ON water_consumption_daily
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON water_consumption_daily TO {APP_ROLE};")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS water_consumption_daily_isolation ON water_consumption_daily;")
    op.drop_table("water_consumption_daily")
