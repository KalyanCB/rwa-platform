"""spatial spine: clusters, sub-clusters, unit templates, overrides, units

Revision ID: 0004
Revises: 0003
Create Date: 2026-07-03

The generic living-space hierarchy (P-4, all config):
  cluster (Tower/Sector) -> sub_cluster (Floor/Avenue) -> unit
A per-cluster floor_template (+ template units) is replicated across floors by the
generator; unit_overrides remove or repurpose specific (level, position) slots.
Every table is society-scoped and under RLS.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TENANT_TABLES = [
    "floor_templates",
    "floor_template_units",
    "clusters",
    "sub_clusters",
    "unit_overrides",
    "units",
]


def _uuid():
    return postgresql.UUID(as_uuid=True)


def _base_cols():
    return [
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", _uuid(), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "floor_templates",
        *_base_cols(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("notes", sa.String(500), nullable=True),
    )
    op.create_table(
        "floor_template_units",
        *_base_cols(),
        sa.Column("template_id", _uuid(), sa.ForeignKey("floor_templates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position_index", sa.Integer(), nullable=False),
        sa.Column("label", sa.String(16), nullable=True),
        sa.Column("facing", sa.String(4), nullable=True),
        sa.Column("area_sqft", sa.Numeric(10, 2), nullable=True),
        sa.Column("category", sa.String(16), nullable=False, server_default="living"),
        sa.Column("unit_type", sa.String(32), nullable=True),
    )
    op.create_table(
        "clusters",
        *_base_cols(),
        sa.Column("code", sa.String(16), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="high_rise"),
        sa.Column("level_min", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("level_max", sa.Integer(), nullable=False, server_default="19"),
        sa.Column("template_id", _uuid(), sa.ForeignKey("floor_templates.id", ondelete="SET NULL"), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("society_id", "code", name="uq_cluster_society_code"),
    )
    op.create_table(
        "sub_clusters",
        *_base_cols(),
        sa.Column("cluster_id", _uuid(), sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code", sa.String(16), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="floor"),
        sa.Column("level_index", sa.Integer(), nullable=False),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("cluster_id", "level_index", name="uq_subcluster_cluster_level"),
    )
    op.create_table(
        "unit_overrides",
        *_base_cols(),
        sa.Column("cluster_id", _uuid(), sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("level_index", sa.Integer(), nullable=False),
        sa.Column("position_index", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(16), nullable=False),  # absent | repurpose
        sa.Column("category", sa.String(16), nullable=True),
        sa.Column("name", sa.String(120), nullable=True),
        sa.UniqueConstraint(
            "cluster_id", "level_index", "position_index", name="uq_override_cluster_level_pos"
        ),
    )
    op.create_table(
        "units",
        *_base_cols(),
        sa.Column("cluster_id", _uuid(), sa.ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sub_cluster_id", _uuid(), sa.ForeignKey("sub_clusters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("position_index", sa.Integer(), nullable=False),
        sa.Column("facing", sa.String(4), nullable=True),
        sa.Column("area_sqft", sa.Numeric(10, 2), nullable=True),
        sa.Column("category", sa.String(16), nullable=False, server_default="living"),
        sa.Column("unit_type", sa.String(32), nullable=True),
        sa.Column("name", sa.String(120), nullable=True),
        sa.Column("occupancy", sa.String(16), nullable=False, server_default="vacant"),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.UniqueConstraint("society_id", "code", name="uq_unit_society_code"),
    )

    for tbl in TENANT_TABLES:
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


def downgrade() -> None:
    for tbl in reversed(TENANT_TABLES):
        op.execute(f"DROP POLICY IF EXISTS {tbl}_isolation ON {tbl};")
    op.drop_table("units")
    op.drop_table("unit_overrides")
    op.drop_table("sub_clusters")
    op.drop_table("clusters")
    op.drop_table("floor_template_units")
    op.drop_table("floor_templates")
