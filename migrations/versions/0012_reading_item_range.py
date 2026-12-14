"""reading_template_items.min_value / max_value — per-point range bounds

Revision ID: 0012
Revises: 0011
Create Date: 2026-07-04

Optional range per reading point (fire tank > reserve, panel voltage 380–430 V…) so the
report can flag out-of-range readings.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("reading_template_items", sa.Column("min_value", sa.Numeric(14, 3), nullable=True))
    op.add_column("reading_template_items", sa.Column("max_value", sa.Numeric(14, 3), nullable=True))


def downgrade() -> None:
    op.drop_column("reading_template_items", "max_value")
    op.drop_column("reading_template_items", "min_value")
