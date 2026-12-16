"""checklist round lifecycle + soft-services observations

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-16

A round is now a LIVING daily record per location: it opens, is filled incrementally
through the day (status 'open'), then consolidates to 'live' (awaiting verify) either
when the supervisor submits or via the 4:45 PM IST auto-finalize job. Adds section_id
(which common-area spot a round covers), round_day (the IST day — one open round per
location/day, and the auto-finalize key) and auto_finalized.

Also adds checklist_observations: FM/AFM inspection findings that become micro-actions
for HK supervisors to fix. Deliberately SEPARATE from the management action tracker
(action_items / CRM / MC) — this stays inside Soft Services (open → fixed → verified).
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026"
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
SUB = "checklist_submissions"
OBS = "checklist_observations"


def upgrade() -> None:
    # --- round lifecycle on checklist_submissions ---
    op.add_column(SUB, sa.Column("section_id", postgresql.UUID(as_uuid=True),
                                 sa.ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True))
    op.add_column(SUB, sa.Column("round_day", sa.Date(), nullable=True))
    op.add_column(SUB, sa.Column("auto_finalized", sa.Boolean(), nullable=False,
                                 server_default=sa.text("false")))
    op.create_index(f"ix_{SUB}_section_id", SUB, ["section_id"])
    op.create_index(f"ix_{SUB}_round_day", SUB, ["round_day"])
    # Backfill round_day for existing rows from performed_at (IST calendar day).
    op.execute(f"UPDATE {SUB} SET round_day = (performed_at AT TIME ZONE 'Asia/Kolkata')::date "
               f"WHERE round_day IS NULL")
    # Existing rows were created pre-lifecycle; they are already submitted → keep 'live'.
    # The column default flips to 'open' for new rows (handled in the model/app).
    op.alter_column(SUB, "status", server_default="open")

    # --- soft-services observations (separate from the action tracker) ---
    op.create_table(
        OBS,
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("society_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("societies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cluster_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("sub_cluster_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("sub_clusters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("section_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("checklist_sections.id", ondelete="SET NULL"), nullable=True),
        sa.Column("submission_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("checklist_submissions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("location_label", sa.String(160), nullable=True),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("severity", sa.String(12), nullable=False, server_default="normal"),
        sa.Column("photos", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("raised_by", sa.String(120), nullable=True),
        sa.Column("assigned_to", sa.String(120), nullable=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="open"),
        sa.Column("fixed_by", sa.String(120), nullable=True),
        sa.Column("fixed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fix_note", sa.Text(), nullable=True),
        sa.Column("fix_photos", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("verified_by", sa.String(120), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attrs", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index(f"ix_{OBS}_society_id", OBS, ["society_id"])
    op.create_index(f"ix_{OBS}_cluster_id", OBS, ["cluster_id"])
    op.create_index(f"ix_{OBS}_sub_cluster_id", OBS, ["sub_cluster_id"])
    op.create_index(f"ix_{OBS}_section_id", OBS, ["section_id"])
    op.create_index(f"ix_{OBS}_status", OBS, ["status"])
    op.execute(f"ALTER TABLE {OBS} ENABLE ROW LEVEL SECURITY;")
    op.execute(f"ALTER TABLE {OBS} FORCE ROW LEVEL SECURITY;")
    op.execute(
        f"""
        CREATE POLICY {OBS}_isolation ON {OBS}
          USING (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid)
          WITH CHECK (society_id = NULLIF(current_setting('app.society_id', true), '')::uuid);
        """
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {OBS} TO {APP_ROLE};")


def downgrade() -> None:
    op.execute(f"DROP POLICY IF EXISTS {OBS}_isolation ON {OBS};")
    op.drop_table(OBS)
    op.alter_column(SUB, "status", server_default="live")
    op.drop_index(f"ix_{SUB}_round_day", table_name=SUB)
    op.drop_index(f"ix_{SUB}_section_id", table_name=SUB)
    for col in ("auto_finalized", "round_day", "section_id"):
        op.drop_column(SUB, col)
