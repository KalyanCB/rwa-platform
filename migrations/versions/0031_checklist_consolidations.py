"""checklist consolidations — one Daily Consolidated Checklist per tower + common area

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-16

A consolidated daily sheet per tower (and one for common area, cluster_id NULL): floors with
an HK-Supervisor round pull that round's data; floors without one carry a 'Confirmed with
staff' toggle (stored in floor_confirms). FM/AFM/CRM sign off the whole sheet once a day.
Society-scoped with RLS, like the other engines.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0031"
down_revision: str | None = "0030"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
TABLE = "checklist_consolidations"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        # NULL cluster_id = the common-area consolidated sheet.
        sa.Column("cluster_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True),
        sa.Column("round_day", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="open"),
        sa.Column("verified_by", sa.String(120), nullable=True),
        sa.Column("verified_role", sa.String(40), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("floor_confirms", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "cluster_id", "round_day", name="uq_consolidation_day"),
    )
    op.create_index(f"ix_{TABLE}_society_id", TABLE, ["society_id"])
    op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY;")
    op.execute(
        f"""
        CREATE POLICY {TABLE}_isolation ON {TABLE}
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {TABLE} TO {APP_ROLE};")


def downgrade() -> None:
    op.execute(f"DROP POLICY IF EXISTS {TABLE}_isolation ON {TABLE};")
    op.drop_table(TABLE)
