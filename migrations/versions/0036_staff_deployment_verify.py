"""staff deployments — maker-checker (submit → verify)

Revision ID: 0036
Revises: 0035
Create Date: 2026-12-17

Every daily staff deployment sheet (HK, Security, MEP, Mgmt, …) is now submitted by FM/AFM and
verified by CRM / Security Officer. Add status + verifier columns. Existing sheets already hold
real data, so backfill them as 'submitted' (awaiting verification).
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0036"
down_revision: str | None = "0035"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "staff_deployments"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("status", sa.String(16), nullable=False, server_default="submitted"))
    op.add_column(TABLE, sa.Column("verified_by", sa.String(120), nullable=True))
    op.add_column(TABLE, sa.Column("verified_role", sa.String(60), nullable=True))
    op.add_column(TABLE, sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True))
    # New rows get their status from the ORM (draft on auto-create, submitted on save).
    op.alter_column(TABLE, "status", server_default=None)


def downgrade() -> None:
    op.drop_column(TABLE, "verified_at")
    op.drop_column(TABLE, "verified_role")
    op.drop_column(TABLE, "verified_by")
    op.drop_column(TABLE, "status")
