"""Website orders: remember which ones were entered in billing

Revision ID: x4i6k8m0p2r3
Revises: w3h5j7l9n1q2
Create Date: 2026-12-28

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'x4i6k8m0p2r3'
down_revision: Union[str, Sequence[str], None] = 'w3h5j7l9n1q2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'web_order_states',
        sa.Column('web_order_id', sa.String(length=36), primary_key=True),
        sa.Column('order_number', sa.String(length=20), nullable=False),
        sa.Column('state', sa.String(length=10), nullable=False),
        sa.Column('quotation_id', sa.Integer(), nullable=True),
        sa.Column('updated_by', sa.String(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table('web_order_states')
