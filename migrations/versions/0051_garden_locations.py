"""Garden & Landscaping foundation — garden_locations + garden_plants.

Location structure blended into the spatial model (cluster + optional podium sub_cluster) plus
the plant-inventory registry (design/expected qty per variety). Society-scoped RLS, same pattern
as the other tenant tables. Monthly counts / daily checklist / MMR aggregation come later.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0051"
down_revision: str | None = "0050"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")


def _rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")
    op.execute(
        f"""
        CREATE POLICY {table}_isolation ON {table}
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO {APP_ROLE};")


def upgrade() -> None:
    op.create_table(
        "garden_locations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cluster_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sub_cluster_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("code", sa.String(length=24), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("area_type", sa.String(length=60), nullable=True),
        sa.Column("approx_area_sqm", sa.Numeric(10, 2), nullable=True),
        sa.Column("planter_boxes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "code", name="uq_garden_location_code"),
    )
    op.create_index("ix_garden_locations_society_id", "garden_locations", ["society_id"])
    op.create_index("ix_garden_locations_cluster", "garden_locations", ["cluster_id"])
    _rls("garden_locations")

    op.create_table(
        "garden_plants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("garden_locations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("layer", sa.String(length=24), nullable=True),
        sa.Column("category", sa.String(length=40), nullable=True),
        sa.Column("common_name", sa.String(length=120), nullable=False),
        sa.Column("botanical_name", sa.String(length=120), nullable=True),
        sa.Column("planter_box", sa.String(length=120), nullable=True),
        sa.Column("design_qty", sa.Numeric(10, 2), nullable=False, server_default="0"),
        sa.Column("length_m", sa.Numeric(10, 2), nullable=True),
        sa.Column("photo_key", sa.String(length=200), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_garden_plants_society_id", "garden_plants", ["society_id"])
    op.create_index("ix_garden_plants_location", "garden_plants", ["location_id"])
    _rls("garden_plants")


def downgrade() -> None:
    op.drop_table("garden_plants")
    op.drop_table("garden_locations")
