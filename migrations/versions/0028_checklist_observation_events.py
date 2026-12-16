"""checklist observation events — HK fix-list timeline (comments + photos + status moves)

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-16

A per-observation timeline for the HK fix-list card popup (newest→oldest), mirroring the
Action Tracker's action_item_events. Each event carries a comment, optional photo keys, and
an optional status move. Society-scoped with RLS, like the other engines.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0028"
down_revision: str | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TABLES = ["checklist_observation_events"]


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
        "checklist_observation_events",
        *_scoped(
            sa.Column(
                "observation_id", postgresql.UUID(as_uuid=True),
                sa.ForeignKey("checklist_observations.id", ondelete="CASCADE"), nullable=False,
            ),
            sa.Column("kind", sa.String(16), nullable=False, server_default="update"),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("photos", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
            sa.Column("status_from", sa.String(12), nullable=True),
            sa.Column("status_to", sa.String(12), nullable=True),
            sa.Column("actor", sa.String(120), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_checklist_observation_events_obs", "checklist_observation_events", ["observation_id"])
    for t in TABLES:
        _rls(t)


def downgrade() -> None:
    for t in reversed(TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
        op.drop_table(t)
