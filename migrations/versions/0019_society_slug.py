"""society slug — per-tenant subdomain key (e.g. le.bms.sribruhan.org → Lansum Etania)

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-14

A short, URL-safe handle on each society so the SPA can resolve a hostname label
(`<slug>.bms...`) to a society and scope itself to that tenant. Nullable + unique;
the bare domain (no slug) keeps showing the all-tenants console.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("societies", sa.Column("slug", sa.String(60), nullable=True))
    op.create_index("uq_societies_slug", "societies", ["slug"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_societies_slug", table_name="societies")
    op.drop_column("societies", "slug")
