"""assets.significance — high-value vs standard (filter out commodity noise)

Revision ID: 0011
Revises: 0010
Create Date: 2026-07-04

A curatable classification so the asset table can hide commodity 'noise' (lights, unit
meters, furniture) and show the equipment that matters (pumps, lifts, panels, DGs, tanks-gear).
Defaults 'standard'; a backfill script promotes the equipment to 'high'.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("assets", sa.Column("significance", sa.String(12), nullable=False, server_default="standard"))


def downgrade() -> None:
    op.drop_column("assets", "significance")
