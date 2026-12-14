"""basements + clubhouse support + leases

Revision ID: 0007
Revises: 0006
Create Date: 2026-07-03

Adds clusters.basement_count (towers/clubhouse get basement floors, no units) and a
leases table — the seed of the lease register (§9.4): a leasable location (Laundry
Room, Supermarket, Restaurant, …) has one lease with its lessee.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def upgrade() -> None:
    op.add_column("clusters", sa.Column("basement_count", sa.Integer(), nullable=False, server_default="0"))

    op.create_table(
        "leases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("lessee", sa.String(200), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("rent", sa.Numeric(12, 2), nullable=True),
        sa.Column("deposit", sa.Numeric(12, 2), nullable=True),
        sa.Column("start_on", sa.Date(), nullable=True),
        sa.Column("end_on", sa.Date(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_leases_society_id", "leases", ["society_id"])
    op.execute("ALTER TABLE leases ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE leases FORCE ROW LEVEL SECURITY;")
    op.execute(
        """
        CREATE POLICY leases_isolation ON leases
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON leases TO {APP_ROLE};")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS leases_isolation ON leases;")
    op.drop_table("leases")
    op.drop_column("clusters", "basement_count")
