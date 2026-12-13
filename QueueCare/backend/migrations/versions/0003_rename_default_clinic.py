"""Rename the initial clinic key without changing queue records.

Revision ID: 0003
Revises: 0002
"""
from typing import Sequence, Union

from alembic import op


revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "UPDATE queue_entries SET clinic_id = 'clinic-main' WHERE clinic_id = 'demo-clinic'"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE queue_entries SET clinic_id = 'demo-clinic' WHERE clinic_id = 'clinic-main'"
    )
