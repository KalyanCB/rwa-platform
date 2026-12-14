"""water_consumption_rollup — per-source received totals (Manjeera/Borewell/Tanker)

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-14

Adds the total water received per source over the period, summed from the daily
rows when a rollup is recalibrated — feeds the weekly/monthly stacked received-water
charts.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0022"
down_revision: str | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for col in ("recv_manjeera", "recv_borewell", "recv_tanker"):
        op.add_column(
            "water_consumption_rollup",
            sa.Column(col, sa.Numeric(14, 3), nullable=False, server_default=sa.text("0")),
        )


def downgrade() -> None:
    for col in ("recv_tanker", "recv_borewell", "recv_manjeera"):
        op.drop_column("water_consumption_rollup", col)
