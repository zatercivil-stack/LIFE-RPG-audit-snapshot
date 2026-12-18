"""Add optional mission coordinates.

Revision ID: 0002_mission_coordinates
Revises: 0001_initial
Create Date: 2026-12-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_mission_coordinates"
down_revision: str | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("mission_definitions", sa.Column("location_latitude", sa.Float(), nullable=True))
    op.add_column("mission_definitions", sa.Column("location_longitude", sa.Float(), nullable=True))
    op.add_column("mission_occurrences", sa.Column("location_latitude", sa.Float(), nullable=True))
    op.add_column("mission_occurrences", sa.Column("location_longitude", sa.Float(), nullable=True))
    op.create_check_constraint(
        "ck_mission_definitions_location_pair",
        "mission_definitions",
        "(location_latitude IS NULL) = (location_longitude IS NULL)",
    )
    op.create_check_constraint(
        "ck_mission_definitions_location_range",
        "mission_definitions",
        "location_latitude IS NULL OR (location_latitude BETWEEN -90 AND 90 AND location_longitude BETWEEN -180 AND 180)",
    )
    op.create_check_constraint(
        "ck_occurrences_location_pair",
        "mission_occurrences",
        "(location_latitude IS NULL) = (location_longitude IS NULL)",
    )
    op.create_check_constraint(
        "ck_occurrences_location_range",
        "mission_occurrences",
        "location_latitude IS NULL OR (location_latitude BETWEEN -90 AND 90 AND location_longitude BETWEEN -180 AND 180)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_occurrences_location_range", "mission_occurrences", type_="check")
    op.drop_constraint("ck_occurrences_location_pair", "mission_occurrences", type_="check")
    op.drop_constraint("ck_mission_definitions_location_range", "mission_definitions", type_="check")
    op.drop_constraint("ck_mission_definitions_location_pair", "mission_definitions", type_="check")
    op.drop_column("mission_occurrences", "location_longitude")
    op.drop_column("mission_occurrences", "location_latitude")
    op.drop_column("mission_definitions", "location_longitude")
    op.drop_column("mission_definitions", "location_latitude")
