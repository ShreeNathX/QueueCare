"""Create queue entries.

Revision ID: 0001
Revises:
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "queue_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clinic_id", sa.String(length=80), nullable=False),
        sa.Column("display_name", sa.String(length=80), nullable=False),
        sa.Column("service", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("called_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("service_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('waiting', 'called', 'in_service', 'completed', 'cancelled', 'no_show')",
            name="ck_queue_entries_status",
        ),
    )
    op.create_index(
        "ix_queue_clinic_status_created",
        "queue_entries",
        ["clinic_id", "status", "created_at"],
    )
    op.create_index(
        "ix_queue_clinic_created_id",
        "queue_entries",
        ["clinic_id", "created_at", "id"],
    )


def downgrade() -> None:
    op.drop_index("ix_queue_clinic_created_id", table_name="queue_entries")
    op.drop_index("ix_queue_clinic_status_created", table_name="queue_entries")
    op.drop_table("queue_entries")
