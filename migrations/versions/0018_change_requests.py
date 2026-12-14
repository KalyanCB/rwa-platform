"""change_requests — maker-checker for Clusters & Sub-clusters (P3 of docs/05)

Revision ID: 0018
Revises: 0017
Create Date: 2026-07-05

A committee member's cluster/sub-cluster change is staged here as `pending`; a
different committee member (or App Admin) approves → it applies. Immutable audit.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def upgrade() -> None:
    op.create_table(
        "change_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("actor_membership_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True),
        sa.Column("actor_label", sa.String(200), nullable=True),
        sa.Column("resource", sa.String(24), nullable=False),
        sa.Column("action", sa.String(48), nullable=False),
        sa.Column("target_ref", sa.String(120), nullable=True),
        sa.Column("payload", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("before_snapshot", postgresql.JSONB(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("approver_membership_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True),
        sa.Column("approver_label", sa.String(200), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("result", postgresql.JSONB(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
    )
    op.create_index("ix_change_requests_society_id", "change_requests", ["society_id"])
    op.create_index("ix_change_requests_status", "change_requests", ["society_id", "status"])
    op.execute("ALTER TABLE change_requests ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE change_requests FORCE ROW LEVEL SECURITY;")
    op.execute("""
        CREATE POLICY change_requests_isolation ON change_requests
        USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
    """)
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON change_requests TO {APP_ROLE};")


def downgrade() -> None:
    op.execute(f"REVOKE ALL ON change_requests FROM {APP_ROLE};")
    op.execute("DROP POLICY IF EXISTS change_requests_isolation ON change_requests;")
    op.drop_table("change_requests")
