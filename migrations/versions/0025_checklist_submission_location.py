"""checklist submission — location + round header fields

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-16

A soft-services round now records WHERE it was run (tower cluster + floor sub_cluster,
or null for a common-area round), a denormalized location_label for reports, the round
header fields from the paper sheet (workers attended, time in/out), and round-level
attachment keys so every round carries Remarks + Attachments at the round level too.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0025"
down_revision: str | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "checklist_submissions"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("cluster_id", postgresql.UUID(as_uuid=True),
                                   sa.ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True))
    op.add_column(TABLE, sa.Column("sub_cluster_id", postgresql.UUID(as_uuid=True),
                                   sa.ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True))
    op.add_column(TABLE, sa.Column("location_label", sa.String(length=160), nullable=True))
    op.add_column(TABLE, sa.Column("workers_attended", sa.Integer(), nullable=True))
    op.add_column(TABLE, sa.Column("time_in", sa.DateTime(timezone=True), nullable=True))
    op.add_column(TABLE, sa.Column("time_out", sa.DateTime(timezone=True), nullable=True))
    op.add_column(TABLE, sa.Column("photos", postgresql.JSONB(astext_type=sa.Text()),
                                   server_default=sa.text("'[]'::jsonb"), nullable=False))
    op.create_index(f"ix_{TABLE}_cluster_id", TABLE, ["cluster_id"])
    op.create_index(f"ix_{TABLE}_sub_cluster_id", TABLE, ["sub_cluster_id"])


def downgrade() -> None:
    op.drop_index(f"ix_{TABLE}_sub_cluster_id", table_name=TABLE)
    op.drop_index(f"ix_{TABLE}_cluster_id", table_name=TABLE)
    for col in ("photos", "time_out", "time_in", "workers_attended",
                "location_label", "sub_cluster_id", "cluster_id"):
        op.drop_column(TABLE, col)
