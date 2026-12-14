"""asset cost — capital / acquisition cost per asset

Revision ID: 0014
Revises: 0013
Create Date: 2026-07-05

A first-class nullable money column on assets (e.g. lift capital cost). No RLS
change needed — inherits the existing assets table policy.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("assets", sa.Column("cost", sa.Numeric(14, 2), nullable=True))


def downgrade() -> None:
    op.drop_column("assets", "cost")
