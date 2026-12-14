"""AMC contracts + coverage + service schedules + service-event log; asset warranty cols

Revision ID: 0008
Revises: 0007
Create Date: 2026-07-04

First-class AMC contracts (society-wide) grouping many assets via amc_coverage; per-asset
PPM schedules (contract | inhouse); an append-only service_events log (corrections supersede).
Assets gain warranty_until / warranty_provider (warranty is intrinsic, per-asset).
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")

_NEW_TABLES = ["amc_contracts", "amc_coverage", "service_schedules", "service_events"]


def _uuid(**kw):
    return sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, **kw)


def _stamps():
    return (
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )


def _society():
    return sa.Column(
        "society_id", postgresql.UUID(as_uuid=True),
        sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False,
    )


def upgrade() -> None:
    # ── assets: warranty (per-asset) ──────────────────────────────────────────
    op.add_column("assets", sa.Column("warranty_until", sa.Date(), nullable=True))
    op.add_column("assets", sa.Column("warranty_provider", sa.String(120), nullable=True))

    # ── amc_contracts ─────────────────────────────────────────────────────────
    op.create_table(
        "amc_contracts",
        _uuid(), *_stamps(), _society(),
        sa.Column("vendor", sa.String(160), nullable=False),
        sa.Column("reference", sa.String(80), nullable=True),
        sa.Column("coverage", sa.String(24), nullable=False, server_default="comprehensive"),
        sa.Column("ppm_frequency", sa.String(16), nullable=True),
        sa.Column("start_on", sa.Date(), nullable=True),
        sa.Column("end_on", sa.Date(), nullable=True),
        sa.Column("cost", sa.Numeric(12, 2), nullable=True),
        sa.Column("cost_period", sa.String(12), nullable=False, server_default="annual"),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )

    # ── amc_coverage (contract 1—* asset) ─────────────────────────────────────
    op.create_table(
        "amc_coverage",
        _uuid(), *_stamps(), _society(),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("amc_contracts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.UniqueConstraint("contract_id", "asset_id", name="uq_amc_coverage_contract_asset"),
    )

    # ── service_schedules (per-asset PPM plan, per source) ────────────────────
    op.create_table(
        "service_schedules",
        _uuid(), *_stamps(), _society(),
        sa.Column("asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.String(12), nullable=False),  # contract | inhouse
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("amc_contracts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("frequency", sa.String(16), nullable=False),
        sa.Column("interval_days", sa.Integer(), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )

    # ── service_events (append-only log) ──────────────────────────────────────
    op.create_table(
        "service_events",
        _uuid(), *_stamps(), _society(),
        sa.Column("asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("amc_contracts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("event_type", sa.String(16), nullable=False),
        sa.Column("performed_by", sa.String(12), nullable=False, server_default="vendor"),
        sa.Column("vendor", sa.String(160), nullable=True),
        sa.Column("technician", sa.String(120), nullable=True),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("restored_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("downtime_min", sa.Integer(), nullable=True),
        sa.Column("severity", sa.String(16), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("superseded_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("service_events.id", ondelete="SET NULL"), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )

    # indexes on the hot foreign keys
    op.create_index("ix_amc_contracts_society_id", "amc_contracts", ["society_id"])
    op.create_index("ix_amc_coverage_society_id", "amc_coverage", ["society_id"])
    op.create_index("ix_amc_coverage_asset_id", "amc_coverage", ["asset_id"])
    op.create_index("ix_service_schedules_society_id", "service_schedules", ["society_id"])
    op.create_index("ix_service_schedules_asset_id", "service_schedules", ["asset_id"])
    op.create_index("ix_service_events_society_id", "service_events", ["society_id"])
    op.create_index("ix_service_events_asset_id", "service_events", ["asset_id"])

    # RLS + grants on every new table (same tenancy policy as the rest)
    for t in _NEW_TABLES:
        op.execute(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY;")
        op.execute(
            f"""
            CREATE POLICY {t}_isolation ON {t}
              USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
              WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
            """
        )
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {t} TO {APP_ROLE};")


def downgrade() -> None:
    for t in reversed(_NEW_TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
    op.drop_table("service_events")
    op.drop_table("service_schedules")
    op.drop_table("amc_coverage")
    op.drop_table("amc_contracts")
    op.drop_column("assets", "warranty_provider")
    op.drop_column("assets", "warranty_until")
