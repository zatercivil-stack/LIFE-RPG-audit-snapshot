"""Create achievement unlock persistence."""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_achievement_unlocks"
down_revision: str | None = "0003_map_coordinate_index"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

def upgrade() -> None:
    op.create_table("achievement_unlocks",sa.Column("id",sa.Uuid(),nullable=False),sa.Column("user_id",sa.Uuid(),nullable=False),sa.Column("achievement_key",sa.String(64),nullable=False),sa.Column("unlocked_at",sa.DateTime(timezone=True),nullable=False),sa.ForeignKeyConstraint(["user_id"],["users.id"],ondelete="CASCADE"),sa.PrimaryKeyConstraint("id"),sa.UniqueConstraint("user_id","achievement_key",name="uq_achievement_unlocks_owner_key"))
    op.create_index("ix_achievement_unlocks_owner_unlocked","achievement_unlocks",["user_id","unlocked_at"])

def downgrade() -> None:
    op.drop_index("ix_achievement_unlocks_owner_unlocked",table_name="achievement_unlocks")
    op.drop_table("achievement_unlocks")
