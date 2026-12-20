"""Floor clean sessions — ground HK-staff Start/Complete capture per tower floor (QR/NFC scan).

A field worker scans a floor tag and taps Start, then Complete. A clean completed under 2
minutes after Start is marked 'discarded' (mis-tap). Society-scoped RLS, same pattern as the
other tenant tables.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0044"
down_revision: str | None = "0043"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
TABLE = "floor_clean_sessions"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cluster_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("sub_cluster_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("location_label", sa.String(length=160), nullable=True),
        sa.Column("clean_date", sa.Date(), nullable=False),
        sa.Column("membership_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True),
        sa.Column("staff_name", sa.String(length=120), nullable=True),
        sa.Column("staff_role", sa.String(length=60), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="in_progress"),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index(f"ix_{TABLE}_floor_day", TABLE, ["society_id", "sub_cluster_id", "clean_date"])
    op.create_index(f"ix_{TABLE}_mine", TABLE, ["society_id", "membership_id", "clean_date", "status"])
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
    op.drop_index(f"ix_{TABLE}_mine", table_name=TABLE)
    op.drop_index(f"ix_{TABLE}_floor_day", table_name=TABLE)
    op.drop_table(TABLE)
