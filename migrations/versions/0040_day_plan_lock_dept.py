"""per-department day-plan lock — freeze each department's plan independently

Adds `department` to checklist_day_plan_locks and makes the unique key
(society, plan_date, department), so HK and MEP freeze separately.
Existing rows backfill to 'HK'.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0040"
down_revision: str | None = "0039"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "checklist_day_plan_locks"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("department", sa.String(24), nullable=False, server_default="HK"))
    op.drop_constraint("uq_checklist_day_plan_lock", TABLE, type_="unique")
    op.create_unique_constraint("uq_checklist_day_plan_lock", TABLE, ["society_id", "plan_date", "department"])


def downgrade() -> None:
    op.drop_constraint("uq_checklist_day_plan_lock", TABLE, type_="unique")
    op.create_unique_constraint("uq_checklist_day_plan_lock", TABLE, ["society_id", "plan_date"])
    op.drop_column(TABLE, "department")
