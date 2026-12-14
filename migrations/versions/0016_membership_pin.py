"""membership PIN credential — lets members (committee/management/staff) log in

Revision ID: 0016
Revises: 0015
Create Date: 2026-07-05

Adds a hashed PIN + set-timestamp to memberships so a member can authenticate
(mobile on Person + PIN on Membership). P1 of the access-control rollout (docs/05).
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("memberships", sa.Column("pin_hash", sa.String(255), nullable=True))
    op.add_column("memberships", sa.Column("pin_set_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("memberships", "pin_set_at")
    op.drop_column("memberships", "pin_hash")
