"""dynamic readings — templates, template items, logs, readings

Revision ID: 0010
Revises: 0009
Create Date: 2026-07-04

Reading templates (what to read) → logs (a filled round) → readings (append-only events).
A template item and a reading each tag exactly one subject (asset OR location).
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
_TABLES = ["reading_templates", "reading_template_items", "reading_logs", "readings"]
_ONE_SUBJECT = "num_nonnulls(asset_id, location_id) = 1"


def _id():
    return sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True)


def _stamps():
    return (
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )


def _society():
    return sa.Column("society_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False)


def upgrade() -> None:
    op.create_table(
        "reading_templates",
        _id(), *_stamps(), _society(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("cadence", sa.String(24), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_table(
        "reading_template_items",
        _id(), *_stamps(), _society(),
        sa.Column("template_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("reading_templates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=True),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=True),
        sa.Column("metric", sa.String(40), nullable=False),
        sa.Column("unit", sa.String(16), nullable=False),
        sa.Column("label", sa.String(120), nullable=True),
        sa.Column("required", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.CheckConstraint(_ONE_SUBJECT, name="ck_reading_item_one_subject"),
    )
    op.create_table(
        "reading_logs",
        _id(), *_stamps(), _society(),
        sa.Column("template_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("reading_templates.id", ondelete="SET NULL"), nullable=True),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reader", sa.String(120), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="submitted"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_table(
        "readings",
        _id(), *_stamps(), _society(),
        sa.Column("log_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("reading_logs.id", ondelete="CASCADE"), nullable=True),
        sa.Column("template_item_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("reading_template_items.id", ondelete="SET NULL"), nullable=True),
        sa.Column("asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=True),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("locations.id", ondelete="CASCADE"), nullable=True),
        sa.Column("metric", sa.String(40), nullable=False),
        sa.Column("unit", sa.String(16), nullable=False),
        sa.Column("value", sa.Numeric(14, 3), nullable=True),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source", sa.String(12), nullable=False, server_default="manual"),
        sa.Column("reader", sa.String(120), nullable=True),
        sa.Column("superseded_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("readings.id", ondelete="SET NULL"), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.CheckConstraint(_ONE_SUBJECT, name="ck_reading_one_subject"),
    )

    op.create_index("ix_reading_templates_society_id", "reading_templates", ["society_id"])
    op.create_index("ix_reading_template_items_society_id", "reading_template_items", ["society_id"])
    op.create_index("ix_reading_template_items_template_id", "reading_template_items", ["template_id"])
    op.create_index("ix_reading_logs_society_id", "reading_logs", ["society_id"])
    op.create_index("ix_readings_society_id", "readings", ["society_id"])
    op.create_index("ix_readings_log_id", "readings", ["log_id"])
    op.create_index("ix_readings_asset_id", "readings", ["asset_id"])
    op.create_index("ix_readings_location_id", "readings", ["location_id"])
    op.create_index("ix_readings_taken_at", "readings", ["taken_at"])

    for t in _TABLES:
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
    for t in reversed(_TABLES):
        op.execute(f"DROP POLICY IF EXISTS {t}_isolation ON {t};")
    op.drop_table("readings")
    op.drop_table("reading_logs")
    op.drop_table("reading_template_items")
    op.drop_table("reading_templates")
