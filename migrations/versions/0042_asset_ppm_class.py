"""Add assets.ppm_class — the equipment class that binds an asset to its PPM service plan.

Nullable: only critical MEP equipment carries a class; lights/furniture/meters stay null
and fall outside PPM scope. No new master table — the asset register stays the source of truth.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042"
down_revision: str | None = "0041"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("assets", sa.Column("ppm_class", sa.String(length=40), nullable=True))
    op.create_index("ix_assets_society_ppm_class", "assets", ["society_id", "ppm_class"])


def downgrade() -> None:
    op.drop_index("ix_assets_society_ppm_class", table_name="assets")
    op.drop_column("assets", "ppm_class")
