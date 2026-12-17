"""checklist day plan — what checklist forms are planned for a day + primary assignee

Daily forms (towers + common area) are always planned; weekly/monthly forms are opt-in per
day (FM/AFM toggle `included`). Every planned form has one primary assignee (HK Supervisor or
AFM). Cadence itself lives in checklist_templates.attrs.cadence (no column). Society-scoped RLS.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037"
down_revision: str | None = "0036"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
TABLE = "checklist_day_plans"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("plan_date", sa.Date(), nullable=False),
        sa.Column("template_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("checklist_templates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("included", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("assignee_membership_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("society_id", "plan_date", "template_id", name="uq_checklist_day_plan"),
    )
    op.create_index(f"ix_{TABLE}_society_id", TABLE, ["society_id"])
    op.create_index(f"ix_{TABLE}_day", TABLE, ["society_id", "plan_date"])
    op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY;")
    op.execute(
        f"""
        CREATE POLICY {TABLE}_isolation ON {TABLE}
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {TABLE} TO {APP_ROLE};")


def downgrade() -> None:
    op.execute(f"DROP POLICY IF EXISTS {TABLE}_isolation ON {TABLE};")
    op.drop_index(f"ix_{TABLE}_day", table_name=TABLE)
    op.drop_index(f"ix_{TABLE}_society_id", table_name=TABLE)
    op.drop_table(TABLE)
