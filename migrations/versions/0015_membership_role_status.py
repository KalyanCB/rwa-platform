"""membership role + status — for the Members (staff/committee) directory

Revision ID: 0015
Revises: 0014
Create Date: 2026-07-05

Adds a human designation (`role`, e.g. President / FM / Housekeeping) and an
active/inactive `status` to the existing memberships table. tier/department/
employer stay as the structural access fields.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("memberships", sa.Column("role", sa.String(60), nullable=True))
    op.add_column("memberships", sa.Column("status", sa.String(16), nullable=False, server_default="active"))


def downgrade() -> None:
    op.drop_column("memberships", "status")
    op.drop_column("memberships", "role")
