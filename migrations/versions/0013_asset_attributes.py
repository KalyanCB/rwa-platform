"""asset_attributes — configurable typed extended attributes per asset

Revision ID: 0013
Revises: 0012
Create Date: 2026-07-04

Per-asset custom fields (nameplate/spec: rated V, HP, phases, make…). Each attribute is
typed (number|text|bool|enum) with an optional unit + enum options and a value.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def upgrade() -> None:
    op.create_table(
        "asset_attributes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("value_type", sa.String(12), nullable=False, server_default="text"),  # number|text|bool|enum
        sa.Column("unit", sa.String(16), nullable=True),
        sa.Column("options", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),  # enum choices
        sa.Column("value", sa.Text(), nullable=True),  # text-encoded value
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_asset_attributes_society_id", "asset_attributes", ["society_id"])
    op.create_index("ix_asset_attributes_asset_id", "asset_attributes", ["asset_id"])
    op.execute("ALTER TABLE asset_attributes ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE asset_attributes FORCE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY asset_attributes_isolation ON asset_attributes
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON asset_attributes TO {APP_ROLE};")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS asset_attributes_isolation ON asset_attributes;")
    op.drop_table("asset_attributes")
