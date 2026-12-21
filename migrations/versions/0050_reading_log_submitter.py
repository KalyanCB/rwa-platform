"""Reading rounds: record the authenticated submitter (accountability).

Adds submitted_by_person_id / submitted_by / submitted_by_login to reading_logs so every
round is attributable to the account that filed it, independent of the free-text reader.

Revision ID: 0050
Revises: 0049
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID as PGUUID

revision: str = "0050"
down_revision: str | None = "0049"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("reading_logs", sa.Column("submitted_by_person_id", PGUUID(as_uuid=True), nullable=True))
    op.add_column("reading_logs", sa.Column("submitted_by", sa.String(length=120), nullable=True))
    op.add_column("reading_logs", sa.Column("submitted_by_login", sa.String(length=40), nullable=True))


def downgrade() -> None:
    op.drop_column("reading_logs", "submitted_by_login")
    op.drop_column("reading_logs", "submitted_by")
    op.drop_column("reading_logs", "submitted_by_person_id")
