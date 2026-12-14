"""water_consumption_rollup — weekly & monthly avg-daily-consumption rollups

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-14

Calibrated when a day is closed: the week (Mon-anchored) and month containing the
closed day are recomputed from the persisted daily rows and stored. Each row holds
the average daily consumption over the complete days in that period (plus the total
and the day counts), which the dashboard charts read directly.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def upgrade() -> None:
    op.create_table(
        "water_consumption_rollup",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("grain", sa.String(8), nullable=False),           # week | month
        sa.Column("period_start", sa.Date(), nullable=False),        # Monday (week) or 1st (month)
        sa.Column("avg_daily_kl", sa.Numeric(14, 3), nullable=True),
        sa.Column("total_kl", sa.Numeric(14, 3), nullable=False, server_default=sa.text("0")),
        sa.Column("days_counted", sa.Integer(), nullable=False, server_default=sa.text("0")),  # complete days
        sa.Column("days_in_period", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("computed_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("society_id", "grain", "period_start", name="uq_water_rollup_society_grain_start"),
    )
    op.create_index("ix_water_rollup_society_id", "water_consumption_rollup", ["society_id"])
    op.execute("ALTER TABLE water_consumption_rollup ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE water_consumption_rollup FORCE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY water_consumption_rollup_isolation ON water_consumption_rollup
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON water_consumption_rollup TO {APP_ROLE};")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS water_consumption_rollup_isolation ON water_consumption_rollup;")
    op.drop_table("water_consumption_rollup")
