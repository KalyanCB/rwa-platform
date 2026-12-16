"""lorawan raw ingest — lorawan_packets

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-16

A secondary (mirror) Semtech UDP endpoint persists every packet the gateway forwards.
Platform-level, NOT society-scoped (no RLS): raw ingest is gateway-wide; a packet is
linked to a society/tank later during the decode step, via its DevAddr. Only the
admin/ingest role writes here, so we GRANT read to the app role but no RLS policy.
"""
import os
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0027"
down_revision: str | None = "0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = os.environ.get("APP_DB_USER", "rwa_app")
TBL = "lorawan_packets"


def upgrade() -> None:
    op.create_table(
        TBL,
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("src_ip", sa.String(64), nullable=True),
        sa.Column("src_port", sa.Integer(), nullable=True),
        sa.Column("gateway_eui", sa.String(16), nullable=True),
        sa.Column("msg_type", sa.String(16), nullable=False),
        sa.Column("proto_version", sa.SmallInteger(), nullable=True),
        sa.Column("token", sa.Integer(), nullable=True),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("mtype", sa.String(24), nullable=True),
        sa.Column("devaddr", sa.String(8), nullable=True),
        sa.Column("fcnt", sa.Integer(), nullable=True),
        sa.Column("freq", sa.Numeric(10, 4), nullable=True),
        sa.Column("datr", sa.String(24), nullable=True),
        sa.Column("rssi", sa.Integer(), nullable=True),
        sa.Column("lsnr", sa.Numeric(6, 2), nullable=True),
        sa.Column("tmst", sa.BigInteger(), nullable=True),
        sa.Column("phy_b64", sa.Text(), nullable=True),
        sa.Column("payload", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index("ix_lorawan_packets_received_at", TBL, ["received_at"])
    op.create_index("ix_lorawan_packets_gateway_eui", TBL, ["gateway_eui"])
    op.create_index("ix_lorawan_packets_devaddr", TBL, ["devaddr"])
    # The app role may read ingested packets (for the later decode/dashboard step);
    # the listener writes via the admin role. No RLS — this is platform-wide data.
    op.execute(f"GRANT SELECT, INSERT ON {TBL} TO {APP_ROLE}")


def downgrade() -> None:
    op.execute(f"REVOKE ALL ON {TBL} FROM {APP_ROLE}")
    op.drop_index("ix_lorawan_packets_devaddr", table_name=TBL)
    op.drop_index("ix_lorawan_packets_gateway_eui", table_name=TBL)
    op.drop_index("ix_lorawan_packets_received_at", table_name=TBL)
    op.drop_table(TBL)
