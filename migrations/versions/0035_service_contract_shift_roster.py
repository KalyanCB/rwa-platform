"""service contracts — per-shift agreed capacity (shift_roster)

Revision ID: 0035
Revises: 0034
Create Date: 2026-12-17

Some departments deploy staff across named shifts with a DIFFERENT agreed capacity per shift
(e.g. MEP: A/B/C each need 1 supervisor + 1 plumber + 1 electrician, General adds a carpenter,
mason, fire officer and extra technicians). The flat `roster` {role: count} can't express that.
Add `shift_roster` {shift: {role: count}} — empty for the common single-roster case. When set,
`roster` is kept as the derived day total so the existing total rollup is unchanged, and the
dashboard additionally flags per-shift shortfalls.
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035"
down_revision: str | None = "0034"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "service_contracts"


def upgrade() -> None:
    op.add_column(
        TABLE,
        sa.Column("shift_roster", postgresql.JSONB(astext_type=sa.Text()),
                  nullable=False, server_default="{}"),
    )
    # Drop the server_default now that existing rows are backfilled; the ORM supplies {} going forward.
    op.alter_column(TABLE, "shift_roster", server_default=None)


def downgrade() -> None:
    op.drop_column(TABLE, "shift_roster")
