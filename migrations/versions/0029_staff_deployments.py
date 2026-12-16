"""staff deployments — Daily Staff Deployment sheet (built via the Form Builder)

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-16

Under Soft Services: a 'staff' template kind (sections = departments, tasks = rows/areas/
posts) is defined in the Form Builder by mgmt/MC; the ops leads then fill one deployment
sheet per society per day per template (area → male/female headcount + equipment/deep-clean,
security posts carry a shift). Society-scoped with RLS, like the other engines.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0029"
down_revision: str | None = "0028"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

TABLES = ["staff_deployment_lines", "staff_deployments"]  # child first for drop order


def _scoped(*cols):
    return (
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        *cols,
    )


def _rls(table: str) -> None:
    op.create_index(f"ix_{table}_society_id", table, ["society_id"])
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
    # Templates gain a kind discriminator: checklist (default) | staff.
    op.add_column(
        "checklist_templates",
        sa.Column("kind", sa.String(16), nullable=False, server_default="checklist"),
    )

    op.create_table(
        "staff_deployments",
        *_scoped(
            sa.Column(
                "template_id", postgresql.UUID(as_uuid=True),
                sa.ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False,
            ),
            sa.Column("deploy_date", sa.Date(), nullable=False),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("created_by", sa.String(120), nullable=True),
            sa.Column("updated_by", sa.String(120), nullable=True),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
        sa.UniqueConstraint("society_id", "deploy_date", "template_id", name="uq_staff_deployment_day"),
    )
    op.create_table(
        "staff_deployment_lines",
        *_scoped(
            sa.Column(
                "deployment_id", postgresql.UUID(as_uuid=True),
                sa.ForeignKey("staff_deployments.id", ondelete="CASCADE"), nullable=False,
            ),
            sa.Column(
                "task_id", postgresql.UUID(as_uuid=True),
                sa.ForeignKey("checklist_tasks.id", ondelete="SET NULL"), nullable=True,
            ),
            sa.Column(
                "section_id", postgresql.UUID(as_uuid=True),
                sa.ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True,
            ),
            sa.Column("area_label", sa.String(160), nullable=False),
            sa.Column("tower_label", sa.String(120), nullable=True),
            sa.Column("shift", sa.String(12), nullable=True),
            sa.Column("male_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("female_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("equipment", sa.String(200), nullable=True),
            sa.Column("deep_clean", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        ),
    )
    op.create_index("ix_staff_deployment_lines_deployment", "staff_deployment_lines", ["deployment_id"])
    for t in TABLES:
        _rls(t)


def downgrade() -> None:
    for t in TABLES:
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
        op.drop_table(t)
    op.drop_column("checklist_templates", "kind")
