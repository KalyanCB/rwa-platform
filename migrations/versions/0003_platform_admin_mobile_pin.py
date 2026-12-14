"""platform admin: mobile + PIN login

Revision ID: 0003
Revises: 0002
Create Date: 2026-07-03

App Admins sign in with mobile + PIN (PIN hashed in password_hash). Email becomes
optional; mobile is the primary unique credential.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("platform_admins", sa.Column("mobile", sa.String(20), nullable=True))
    op.create_unique_constraint("uq_platform_admins_mobile", "platform_admins", ["mobile"])
    op.alter_column("platform_admins", "email", existing_type=sa.String(254), nullable=True)


def downgrade() -> None:
    op.alter_column("platform_admins", "email", existing_type=sa.String(254), nullable=False)
    op.drop_constraint("uq_platform_admins_mobile", "platform_admins", type_="unique")
    op.drop_column("platform_admins", "mobile")
