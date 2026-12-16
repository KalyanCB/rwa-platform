"""staff deployment shift — sheet-level shift (Security filled once per shift)

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-16

Security deployment is filled twice a day (morning + evening) as two separate sheets, with
shift as a single sheet-level field. Move shift onto staff_deployments and make a sheet unique
per (society, date, template, shift). Housekeeping uses shift='' (one sheet/day).
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0030"
down_revision: str | None = "0029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "staff_deployments",
        sa.Column("shift", sa.String(12), nullable=False, server_default=""),
    )
    op.drop_constraint("uq_staff_deployment_day", "staff_deployments", type_="unique")
    op.create_unique_constraint(
        "uq_staff_deployment_day", "staff_deployments",
        ["society_id", "deploy_date", "template_id", "shift"],
    )


def downgrade() -> None:
    op.drop_constraint("uq_staff_deployment_day", "staff_deployments", type_="unique")
    op.create_unique_constraint(
        "uq_staff_deployment_day", "staff_deployments",
        ["society_id", "deploy_date", "template_id"],
    )
    op.drop_column("staff_deployments", "shift")
