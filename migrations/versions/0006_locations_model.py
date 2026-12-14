"""unified locations model (Direction B)

Revision ID: 0006
Revises: 0005
Create Date: 2026-07-03

Replaces the units-island (units / unit_assets / unit_asset_types) with a single
locations tree: a Unit is a location(type=unit) + unit_detail; common areas,
service shafts and amenities are locations too. Assets are one registry keyed to
any location. clusters / sub_clusters / floor_templates / unit_overrides stay as
the structural skeleton. LEWA data is fully regenerated from seed scripts, so this
is a clean cutover, not a data migration.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
NEW_TABLES = ["location_types", "locations", "unit_detail", "asset_types", "assets"]


def _uuid():
    return postgresql.UUID(as_uuid=True)


def _base_cols():
    return [
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", _uuid(), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
    ]


def _apply_rls(tbl: str) -> None:
    op.create_index(f"ix_{tbl}_society_id", tbl, ["society_id"])
    op.execute(f"ALTER TABLE {tbl} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {tbl} FORCE ROW LEVEL SECURITY;")
    op.execute(
        f"""
        CREATE POLICY {tbl}_isolation ON {tbl}
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {tbl} TO {APP_ROLE};")


def upgrade() -> None:
    # ── Drop the units-island (regenerable dev data) ──
    op.drop_table("unit_assets")
    op.drop_table("unit_asset_types")
    op.drop_table("units")

    # ── location_types: catalog of what a location can be (config) ──
    op.create_table(
        "location_types",
        *_base_cols(),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("category", sa.String(24), nullable=False),  # unit|common_area|service_shaft|amenity|…
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("default_per_floor", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.UniqueConstraint("society_id", "code", name="uq_location_type_society_code"),
    )

    # ── locations: the one tree ──
    op.create_table(
        "locations",
        *_base_cols(),
        sa.Column("type_id", _uuid(), sa.ForeignKey("location_types.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("parent_id", _uuid(), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=True),
        sa.Column("cluster_id", _uuid(), sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True),
        sa.Column("sub_cluster_id", _uuid(), sa.ForeignKey("sub_clusters.id", ondelete="CASCADE"), nullable=True),
        sa.Column("code", sa.String(40), nullable=True),
        sa.Column("name", sa.String(120), nullable=True),
        sa.Column("area_sqft", sa.Numeric(12, 2), nullable=True),
        sa.Column("position_index", sa.Integer(), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "code", name="uq_location_society_code"),
    )
    op.create_index("ix_locations_parent_id", "locations", ["parent_id"])
    op.create_index("ix_locations_sub_cluster_id", "locations", ["sub_cluster_id"])
    op.create_index("ix_locations_cluster_id", "locations", ["cluster_id"])

    # ── unit_detail: the billing/physical specifics of a unit-location ──
    op.create_table(
        "unit_detail",
        *_base_cols(),
        sa.Column("location_id", _uuid(), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("facing", sa.String(4), nullable=True),
        sa.Column("unit_type", sa.String(32), nullable=True),
        sa.Column("category", sa.String(16), nullable=False, server_default="living"),
        sa.Column("occupancy", sa.String(16), nullable=False, server_default="vacant"),
        sa.Column("name", sa.String(120), nullable=True),
    )

    # ── asset_types: one broadened catalog ──
    op.create_table(
        "asset_types",
        *_base_cols(),
        sa.Column("code", sa.String(40), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("category", sa.String(24), nullable=False, server_default="general"),
        sa.Column("mobility", sa.String(12), nullable=False, server_default="movable"),
        sa.Column("default_for_type", sa.String(40), nullable=True),  # location_type code to auto-provision on
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("society_id", "code", name="uq_asset_type_society_code"),
    )

    # ── assets: attaches to ANY location ──
    op.create_table(
        "assets",
        *_base_cols(),
        sa.Column("location_id", _uuid(), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type_id", _uuid(), sa.ForeignKey("asset_types.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("name", sa.String(120), nullable=True),
        sa.Column("identifier", sa.String(80), nullable=True),
        sa.Column("quantity", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("mobility", sa.String(12), nullable=False, server_default="movable"),
        sa.Column("make", sa.String(120), nullable=True),
        sa.Column("provider", sa.String(120), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("installed_on", sa.Date(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_assets_location_id", "assets", ["location_id"])

    for tbl in NEW_TABLES:
        _apply_rls(tbl)


def downgrade() -> None:
    for tbl in reversed(NEW_TABLES):
        op.execute(f"DROP POLICY IF EXISTS {tbl}_isolation ON {tbl};")
    op.drop_table("assets")
    op.drop_table("asset_types")
    op.drop_table("unit_detail")
    op.drop_table("locations")
    op.drop_table("location_types")
    # Note: does not recreate the dropped units-island (regenerate via 0004/0005 code if needed).
