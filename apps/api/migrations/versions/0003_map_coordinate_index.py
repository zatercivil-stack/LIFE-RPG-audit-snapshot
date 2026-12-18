"""Index owner-scoped mission coordinates for map viewport queries.

Revision ID: 0003_map_coordinate_index
Revises: 0002_mission_coordinates
Create Date: 2026-12-14
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0003_map_coordinate_index"
down_revision: str | None = "0002_mission_coordinates"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_occurrences_owner_map_coordinates",
        "mission_occurrences",
        ["user_id", "location_latitude", "location_longitude"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_occurrences_owner_map_coordinates",
        table_name="mission_occurrences",
    )
