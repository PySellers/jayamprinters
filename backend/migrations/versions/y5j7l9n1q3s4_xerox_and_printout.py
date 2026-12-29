"""Xerox and Printout are two separate services (the word "Photocopy" is dropped)

Revision ID: y5j7l9n1q3s4
Revises: x4i6k8m0p2r3
Create Date: 2026-12-29

"""
from typing import Sequence, Union

from alembic import op
from sqlalchemy.orm import Session

from app.utils import xerox_printout_split


revision: str = 'y5j7l9n1q3s4'
down_revision: Union[str, Sequence[str], None] = 'x4i6k8m0p2r3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    db = Session(bind=op.get_bind())
    xerox_printout_split.apply(db)
    db.flush()


def downgrade() -> None:
    """Data only: the old names are not put back."""
