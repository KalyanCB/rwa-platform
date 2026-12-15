"""action tracker — community action items Kanban

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-15

A Kanban board of action items juggled between roles (AFM<FM<CRM<MC), moving across
status columns, with a per-item timeline of events (comments, status moves, reassigns).
Society-scoped with RLS, mirroring the other engines.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0024"
down_revision: str | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TABLES = ["action_items", "action_item_events"]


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
        "action_items",
        *_scoped(
            sa.Column("title", sa.String(200), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("status", sa.String(32), nullable=False, server_default="not_started"),
            sa.Column("owner_role", sa.String(16), nullable=False, server_default="FM"),
            # when the item last entered its current status (drives the aging colour)
            sa.Column("status_since", sa.DateTime(timezone=True), nullable=True),
            sa.Column("assignee", sa.String(120), nullable=True),
            sa.Column("assignee_person_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("priority", sa.String(8), nullable=False, server_default="med"),
            sa.Column("due_date", sa.Date(), nullable=True),
            sa.Column("raised_by", sa.String(120), nullable=True),
            sa.Column("display_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("last_update", sa.Text(), nullable=True),
            sa.Column("last_update_by", sa.String(120), nullable=True),
            sa.Column("last_update_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_by", sa.String(120), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_action_items_status", "action_items", ["society_id", "status"])
    op.create_table(
        "action_item_events",
        *_scoped(
            sa.Column("action_item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("action_items.id", ondelete="CASCADE"), nullable=False),
            sa.Column("kind", sa.String(24), nullable=False, server_default="update"),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("status_from", sa.String(32), nullable=True),
            sa.Column("status_to", sa.String(32), nullable=True),
            sa.Column("owner_from", sa.String(16), nullable=True),
            sa.Column("owner_to", sa.String(16), nullable=True),
            sa.Column("actor", sa.String(120), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_action_item_events_item", "action_item_events", ["action_item_id"])
    for t in TABLES:
        _rls(t)


def downgrade() -> None:
    for t in reversed(TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
        op.drop_table(t)
