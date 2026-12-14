"""water tanks — tank_detail (1:1 with location(type=tank))

Revision ID: 0009
Revises: 0008
Create Date: 2026-07-04

A tank is a location(type=tank) + a tank_detail carrying the static/config side
(service, capacity, calibration, fill-sources). Stock is NOT here — it's derived from
the readings event stream (a later migration).
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def upgrade() -> None:
    op.create_table(
        "tank_detail",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("service", sa.String(16), nullable=False),
        sa.Column("capacity_kl", sa.Numeric(10, 2), nullable=True),
        sa.Column("level_unit", sa.String(8), nullable=False, server_default="cm"),
        sa.Column("calibration_type", sa.String(8), nullable=False, server_default="none"),
        sa.Column("full_level", sa.Numeric(10, 2), nullable=True),
        sa.Column("calibration_points", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("fill_sources", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("min_reserve_kl", sa.Numeric(10, 2), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_tank_detail_society_id", "tank_detail", ["society_id"])
    op.execute("ALTER TABLE tank_detail ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE tank_detail FORCE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY tank_detail_isolation ON tank_detail
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON tank_detail TO {APP_ROLE};")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS tank_detail_isolation ON tank_detail;")
    op.drop_table("tank_detail")
