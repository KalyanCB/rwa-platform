"""service contracts — rename agreed_capacities → service_contracts + contract header

Revision ID: 0033
Revises: 0032
Create Date: 2026-12-16

Agreed Capacity is a term of a manpower/service CONTRACT, not a form. Rename the (brand-new,
empty) agreed_capacities table to service_contracts and add the commercial header columns
(vendor / reference / term / value / status). The agreed roster stays as the key operational
term. RLS/grants follow the table through the rename; we rename the policy for tidiness.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0033"
down_revision: str | None = "0032"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
OLD = "agreed_capacities"
NEW = "service_contracts"


def upgrade() -> None:
    op.rename_table(OLD, NEW)
    op.execute(f"ALTER INDEX IF EXISTS ix_{OLD}_society_id RENAME TO ix_{NEW}_society_id;")
    op.execute(f"ALTER TABLE {NEW} RENAME CONSTRAINT uq_agreed_capacity_dept TO uq_service_contract_dept;")
    op.execute(f"ALTER POLICY {OLD}_isolation ON {NEW} RENAME TO {NEW}_isolation;")
    op.add_column(NEW, sa.Column("vendor", sa.String(160), nullable=True))
    op.add_column(NEW, sa.Column("reference", sa.String(80), nullable=True))
    op.add_column(NEW, sa.Column("start_on", sa.Date(), nullable=True))
    op.add_column(NEW, sa.Column("end_on", sa.Date(), nullable=True))
    op.add_column(NEW, sa.Column("cost", sa.Numeric(12, 2), nullable=True))
    op.add_column(NEW, sa.Column("cost_period", sa.String(12), nullable=False, server_default="monthly"))
    op.add_column(NEW, sa.Column("status", sa.String(16), nullable=False, server_default="active"))


def downgrade() -> None:
    for col in ("status", "cost_period", "cost", "end_on", "start_on", "reference", "vendor"):
        op.drop_column(NEW, col)
    op.execute(f"ALTER POLICY {NEW}_isolation ON {NEW} RENAME TO {OLD}_isolation;")
    op.execute(f"ALTER TABLE {NEW} RENAME CONSTRAINT uq_service_contract_dept TO uq_agreed_capacity_dept;")
    op.execute(f"ALTER INDEX IF EXISTS ix_{NEW}_society_id RENAME TO ix_{OLD}_society_id;")
    op.rename_table(NEW, OLD)
