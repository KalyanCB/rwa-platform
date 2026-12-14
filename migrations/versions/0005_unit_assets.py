"""per-unit association assets (electricity/gas meters, extensible)

Revision ID: 0005
Revises: 0004
Create Date: 2026-07-03

unit_asset_types = per-society catalog of asset kinds (electricity_meter, gas_meter, …).
unit_assets = instances attached to a unit. Both society-scoped + RLS.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
TENANT_TABLES = ["unit_asset_types", "unit_assets"]


def _uuid():
    return postgresql.UUID(as_uuid=True)


def _base_cols():
    return [
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", _uuid(), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "unit_asset_types",
        *_base_cols(),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("default_per_unit", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.UniqueConstraint("society_id", "code", name="uq_unit_asset_type_society_code"),
    )
    op.create_table(
        "unit_assets",
        *_base_cols(),
        sa.Column("unit_id", _uuid(), sa.ForeignKey("units.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type_id", _uuid(), sa.ForeignKey("unit_asset_types.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("identifier", sa.String(80), nullable=True),  # meter number / serial
        sa.Column("make", sa.String(120), nullable=True),
        sa.Column("provider", sa.String(120), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("installed_on", sa.Date(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_unit_assets_unit_id", "unit_assets", ["unit_id"])

    for tbl in TENANT_TABLES:
        op.create_index(f"ix_{tbl}_society_id", tbl, ["society_id"])
        op.execute(f"ALTER TABLE {tbl} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {tbl} FORCE ROW LEVEL SECURITY;")
        op.execute(
            f"""
            CREATE POLICY {tbl}_isolation ON {tbl}
              USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
              WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
            """
        )
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {tbl} TO {APP_ROLE};")


def downgrade() -> None:
    for tbl in reversed(TENANT_TABLES):
        op.execute(f"DROP POLICY IF EXISTS {tbl}_isolation ON {tbl};")
    op.drop_table("unit_assets")
    op.drop_table("unit_asset_types")
