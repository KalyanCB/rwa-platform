"""soft services (housekeeping) checklists

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-14

Dynamic HK checklists: templates -> sections -> tasks define the carry-pad
checklist; a submission is one filled round with an entry per task. A submission
is 'live' until an FM/AFM verifies it. All tables are society-scoped with RLS,
mirroring the readings engine.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TABLES = [
    "checklist_templates",
    "checklist_sections",
    "checklist_tasks",
    "checklist_submissions",
    "checklist_entries",
]


def _scoped(*cols):
    """Common society-scoped columns + the caller's own columns."""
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
        "checklist_templates",
        *_scoped(
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("area", sa.String(24), nullable=False, server_default="common_area"),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("display_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_table(
        "checklist_sections",
        *_scoped(
            sa.Column("template_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False),
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("display_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_table(
        "checklist_tasks",
        *_scoped(
            sa.Column("section_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("checklist_sections.id", ondelete="CASCADE"), nullable=False),
            sa.Column("text", sa.Text(), nullable=False),
            sa.Column("requires_photo", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("display_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_table(
        "checklist_submissions",
        *_scoped(
            sa.Column("template_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("checklist_templates.id", ondelete="SET NULL"), nullable=True),
            sa.Column("performed_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("performer", sa.String(120), nullable=True),
            sa.Column("status", sa.String(16), nullable=False, server_default="live"),
            sa.Column("verified_by", sa.String(120), nullable=True),
            sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_table(
        "checklist_entries",
        *_scoped(
            sa.Column("submission_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("checklist_submissions.id", ondelete="CASCADE"), nullable=False),
            sa.Column("task_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("checklist_tasks.id", ondelete="SET NULL"), nullable=True),
            sa.Column("status", sa.String(16), nullable=False, server_default="not_started"),
            sa.Column("checked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("remarks", sa.Text(), nullable=True),
            sa.Column("photos", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    for t in TABLES:
        _rls(t)


def downgrade() -> None:
    for t in reversed(TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
        op.drop_table(t)
