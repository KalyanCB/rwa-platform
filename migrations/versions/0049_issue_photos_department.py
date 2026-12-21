"""Issue Tracker: add photos + department, and re-map statuses to New/In Progress/Job Done/Verified.

Revision ID: 0049
Revises: 0048
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0049"
down_revision: str | None = "0048"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("issue_items", sa.Column("department", sa.String(length=24), nullable=True))
    op.add_column(
        "issue_items",
        sa.Column("photos", JSONB(), nullable=False, server_default="[]"),
    )
    # Re-map the old status lane names to the new ones.
    op.execute("UPDATE issue_items SET status = 'new' WHERE status = 'not_started'")
    op.execute("UPDATE issue_items SET status = 'job_done' WHERE status = 'awaiting_mc_approval'")
    op.execute("UPDATE issue_items SET status = 'verified' WHERE status = 'completed'")
    op.execute("UPDATE issue_items SET status_from = 'new' WHERE status_from = 'not_started'")
    op.execute("UPDATE issue_items SET status_to = 'new' WHERE status_to = 'not_started'")
    op.execute("UPDATE issue_item_events SET status_from = 'new' WHERE status_from = 'not_started'")
    op.execute("UPDATE issue_item_events SET status_to = 'new' WHERE status_to = 'not_started'")
    op.execute("UPDATE issue_item_events SET status_from = 'job_done' WHERE status_from = 'awaiting_mc_approval'")
    op.execute("UPDATE issue_item_events SET status_to = 'job_done' WHERE status_to = 'awaiting_mc_approval'")
    op.execute("UPDATE issue_item_events SET status_from = 'verified' WHERE status_from = 'completed'")
    op.execute("UPDATE issue_item_events SET status_to = 'verified' WHERE status_to = 'completed'")
    # drop the server_default now that existing rows are backfilled
    op.alter_column("issue_items", "photos", server_default=None)


def downgrade() -> None:
    op.execute("UPDATE issue_items SET status = 'not_started' WHERE status = 'new'")
    op.execute("UPDATE issue_items SET status = 'awaiting_mc_approval' WHERE status = 'job_done'")
    op.execute("UPDATE issue_items SET status = 'completed' WHERE status = 'verified'")
    op.drop_column("issue_items", "photos")
    op.drop_column("issue_items", "department")
