"""tenancy spine + RLS foundation

Revision ID: 0001
Revises:
Create Date: 2026-07-03

Creates the tenant root (societies), cross-society identity (persons), and
memberships — then stands up the Row-Level Security foundation (P-6):
  * a non-superuser application role that the API connects as,
  * RLS enabled + FORCED on every tenant-scoped table,
  * policies keyed on current_setting('app.society_id').
The owner/superuser that runs this migration BYPASSES RLS (provisioning path);
the app role is SUBJECT to it (tenant path).
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
APP_PASSWORD = os.environ.get("APP_DB_PASSWORD", "rwa_app").replace("'", "''")


def upgrade() -> None:
    op.create_table(
        "societies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("city", sa.String(120), nullable=True),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("day_boundary", sa.Time(), nullable=False, server_default=sa.text("'06:00'")),
        sa.Column("status", sa.String(32), nullable=False, server_default="active"),
    )

    op.create_table(
        "persons",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("display_name", sa.String(200), nullable=False),
        sa.Column("phone", sa.String(20), nullable=True, unique=True),
        sa.Column("email", sa.String(254), nullable=True),
    )

    op.create_table(
        "memberships",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column(
            "society_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("societies.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "person_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("persons.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("tier", sa.String(32), nullable=False),
        sa.Column("department", sa.String(32), nullable=True),
        sa.Column("employer", sa.String(32), nullable=False),
        sa.Column("auth_kind", sa.String(16), nullable=False, server_default="pin"),
        sa.Column("active_from", sa.Date(), nullable=True),
        sa.Column("active_to", sa.Date(), nullable=True),
        sa.UniqueConstraint("person_id", "society_id", "department", name="uq_membership_person_society_dept"),
    )
    op.create_index("ix_memberships_society_id", "memberships", ["society_id"])

    # ── Application role (non-superuser, LOGIN) — the API connects as this ──
    op.execute(
        f"""
        DO $$ BEGIN
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
            CREATE ROLE {APP_ROLE} LOGIN PASSWORD '{APP_PASSWORD}';
          END IF;
        END $$;
        """
    )
    op.execute(f"GRANT USAGE ON SCHEMA public TO {APP_ROLE};")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON societies, memberships TO {APP_ROLE};")
    op.execute(f"GRANT SELECT ON persons TO {APP_ROLE};")

    # ── RLS: enable + FORCE on every tenant-scoped table ──
    for tbl in ("societies", "persons", "memberships"):
        op.execute(f"ALTER TABLE {tbl} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {tbl} FORCE ROW LEVEL SECURITY;")

    # societies: you can only see/act on the society you are scoped to.
    op.execute(
        """
        CREATE POLICY society_isolation ON societies
          USING (id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    # memberships: strict tenant isolation on read and write.
    op.execute(
        """
        CREATE POLICY membership_isolation ON memberships
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    # persons: cross-society identity, but visible to a tenant ONLY if the person
    # holds a membership in the currently-scoped society (C10 identity model).
    op.execute(
        """
        CREATE POLICY person_visibility ON persons
          FOR SELECT
          USING (EXISTS (
            SELECT 1 FROM memberships m
            WHERE m.person_id = persons.id
              AND m.society_id = NULLIF(current_setting('app.society_id', true), '')::uuid
          ));
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS person_visibility ON persons;")
    op.execute("DROP POLICY IF EXISTS membership_isolation ON memberships;")
    op.execute("DROP POLICY IF EXISTS society_isolation ON societies;")
    op.execute(f"REVOKE ALL ON societies, persons, memberships FROM {APP_ROLE};")
    op.drop_index("ix_memberships_society_id", table_name="memberships")
    op.drop_table("memberships")
    op.drop_table("persons")
    op.drop_table("societies")
    # Role intentionally not dropped (may be shared across databases/environments).
