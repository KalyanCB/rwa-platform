"""day plan per tower — a tower-area checklist (e.g. Tower Floor Round) is planned and
assigned once PER TOWER, so each tower gets its own primary assignee.

Adds checklist_day_plans.cluster_id (the tower; NULL for common/weekly/monthly single forms)
and swaps the plain unique constraint for a functional one that treats NULL cluster as a single
slot (COALESCE to the zero-UUID).
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038"
down_revision: str | None = "0037"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "checklist_day_plans"
_ZERO = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.add_column(
        TABLE,
        sa.Column("cluster_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True),
    )
    op.drop_constraint("uq_checklist_day_plan", TABLE, type_="unique")
    op.execute(
        f"""
        CREATE UNIQUE INDEX uq_checklist_day_plan ON {TABLE}
          (society_id, plan_date, template_id, COALESCE(cluster_id, '{_ZERO}'::uuid));
        """
    )


def downgrade() -> None:
    op.execute(f"DROP INDEX IF EXISTS uq_checklist_day_plan;")
    op.drop_column(TABLE, "cluster_id")
    op.create_unique_constraint(
        "uq_checklist_day_plan", TABLE, ["society_id", "plan_date", "template_id"]
    )
