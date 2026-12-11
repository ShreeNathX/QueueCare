"""Add hashed patient ticket tokens.

Revision ID: 0002
Revises: 0001
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("queue_entries", sa.Column("access_token_hash", sa.String(length=64), nullable=True))
    op.create_index(
        "ix_queue_entries_access_token_hash",
        "queue_entries",
        ["access_token_hash"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("ix_queue_entries_access_token_hash", table_name="queue_entries")
    op.drop_column("queue_entries", "access_token_hash")
