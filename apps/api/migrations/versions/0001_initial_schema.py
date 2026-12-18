"""Initial LIFE RPG persistence schema.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("normalized_login", sa.String(length=190), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("normalized_login", name="uq_users_normalized_login"),
    )
    op.create_table(
        "activity_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("life_area", sa.String(length=32), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("duration_minutes", sa.Integer(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_activity_logs_owner_occurred",
        "activity_logs",
        ["user_id", "occurred_at"],
        unique=False,
    )
    op.create_table(
        "auth_sessions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("csrf_token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash", name="uq_auth_sessions_token_hash"),
    )
    op.create_index(
        "ix_auth_sessions_user_expiry",
        "auth_sessions",
        ["user_id", "expires_at"],
        unique=False,
    )
    op.create_table(
        "game_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "event_type",
            sa.Enum(
                "mission.created", "mission.started", "mission.completed",
                "mission.cancelled", "mission.expired", "mission.definition.updated",
                "mission.definition.archived", "activity.created", "activity.updated",
                "activity.deleted", "activity.restored", "xp.corrected",
                name="gameeventtype", native_enum=False, length=32,
            ),
            nullable=False,
        ),
        sa.Column("aggregate_id", sa.Uuid(), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=160), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "id", name="uq_game_events_owner_id"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_game_events_idempotency"),
    )
    op.create_index(
        "ix_game_events_owner_occurred",
        "game_events",
        ["user_id", "occurred_at"],
        unique=False,
    )
    op.create_table(
        "mission_definitions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "mission_type",
            sa.Enum("main", "side", "daily", "challenge", name="missiontype", native_enum=False, length=24),
            nullable=False,
        ),
        sa.Column("life_area", sa.String(length=32), nullable=False),
        sa.Column(
            "difficulty",
            sa.Enum("easy", "normal", "hard", "elite", name="difficulty", native_enum=False, length=16),
            nullable=False,
        ),
        sa.Column("base_xp", sa.Integer(), nullable=False),
        sa.Column("requires_all_subtasks", sa.Boolean(), nullable=False),
        sa.Column("is_archived", sa.Boolean(), nullable=False),
        sa.Column("definition_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("base_xp >= 0", name="ck_mission_definitions_base_xp_nonnegative"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "id", name="uq_mission_definitions_owner_id"),
    )
    op.create_index(
        "ix_mission_definitions_owner_archived",
        "mission_definitions",
        ["user_id", "is_archived"],
        unique=False,
    )
    op.create_table(
        "user_settings",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("locale", sa.String(length=12), nullable=False),
        sa.Column("display_name", sa.String(length=80), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.create_table(
        "mission_occurrences",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("definition_id", sa.Uuid(), nullable=False),
        sa.Column("occurrence_key", sa.String(length=160), nullable=False),
        sa.Column(
            "status",
            sa.Enum("available", "in_progress", "completed", "cancelled", "expired",
                    name="missionstatus", native_enum=False, length=24),
            nullable=False,
        ),
        sa.Column("title_snapshot", sa.String(length=160), nullable=False),
        sa.Column("description_snapshot", sa.Text(), nullable=True),
        sa.Column(
            "mission_type_snapshot",
            sa.Enum("main", "side", "daily", "challenge", name="missiontype", native_enum=False, length=24),
            nullable=False,
        ),
        sa.Column("life_area_snapshot", sa.String(length=32), nullable=False),
        sa.Column(
            "difficulty_snapshot",
            sa.Enum("easy", "normal", "hard", "elite", name="difficulty", native_enum=False, length=16),
            nullable=False,
        ),
        sa.Column("xp_award", sa.Integer(), nullable=False),
        sa.Column("requires_all_subtasks_snapshot", sa.Boolean(), nullable=False),
        sa.Column("definition_version_snapshot", sa.Integer(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=True),
        sa.Column("timezone_snapshot", sa.String(length=64), nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("xp_award >= 0", name="ck_occurrences_xp_nonnegative"),
        sa.ForeignKeyConstraint(
            ["user_id", "definition_id"],
            ["mission_definitions.user_id", "mission_definitions.id"],
            name="fk_occurrences_definition_owner",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "definition_id", "occurrence_key",
            name="uq_mission_occurrences_schedule_slot",
        ),
        sa.UniqueConstraint("user_id", "id", name="uq_mission_occurrences_owner_id"),
    )
    op.create_index(
        "ix_occurrences_owner_status_due",
        "mission_occurrences",
        ["user_id", "status", "due_at"],
        unique=False,
    )
    op.create_table(
        "subtask_definitions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("mission_definition_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_required", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "mission_definition_id"],
            ["mission_definitions.user_id", "mission_definitions.id"],
            name="fk_subtasks_definition_owner",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("mission_definition_id", "sort_order", name="uq_subtasks_order"),
        sa.UniqueConstraint("user_id", "id", name="uq_subtask_definitions_owner_id"),
    )
    op.create_table(
        "xp_transactions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("source_event_id", sa.Uuid(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("transaction_kind", sa.String(length=24), nullable=False),
        sa.Column("correction_of_id", sa.Uuid(), nullable=True),
        sa.Column("reason", sa.String(length=500), nullable=True),
        sa.Column("idempotency_key", sa.String(length=160), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("amount <> 0", name="ck_xp_transactions_nonzero"),
        sa.ForeignKeyConstraint(
            ["correction_of_id"], ["xp_transactions.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "source_event_id"],
            ["game_events.user_id", "game_events.id"],
            name="fk_xp_transactions_event_owner",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_xp_transactions_idempotency"),
    )
    op.create_index(
        "ix_xp_transactions_owner_created",
        "xp_transactions",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_table(
        "occurrence_subtasks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("occurrence_id", sa.Uuid(), nullable=False),
        sa.Column("source_subtask_id", sa.Uuid(), nullable=True),
        sa.Column("title_snapshot", sa.String(length=160), nullable=False),
        sa.Column("is_required", sa.Boolean(), nullable=False),
        sa.Column("is_completed", sa.Boolean(), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id", "occurrence_id"],
            ["mission_occurrences.user_id", "mission_occurrences.id"],
            name="fk_occurrence_subtasks_occurrence_owner",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("occurrence_id", "source_subtask_id", name="uq_occurrence_subtask_source"),
    )
    op.create_index(
        "ix_occurrence_subtasks_occurrence",
        "occurrence_subtasks",
        ["user_id", "occurrence_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_occurrence_subtasks_occurrence", table_name="occurrence_subtasks")
    op.drop_table("occurrence_subtasks")
    op.drop_index("ix_xp_transactions_owner_created", table_name="xp_transactions")
    op.drop_table("xp_transactions")
    op.drop_table("subtask_definitions")
    op.drop_index("ix_occurrences_owner_status_due", table_name="mission_occurrences")
    op.drop_table("mission_occurrences")
    op.drop_table("user_settings")
    op.drop_index("ix_mission_definitions_owner_archived", table_name="mission_definitions")
    op.drop_table("mission_definitions")
    op.drop_index("ix_game_events_owner_occurred", table_name="game_events")
    op.drop_table("game_events")
    op.drop_index("ix_auth_sessions_user_expiry", table_name="auth_sessions")
    op.drop_table("auth_sessions")
    op.drop_index("ix_activity_logs_owner_occurred", table_name="activity_logs")
    op.drop_table("activity_logs")
    op.drop_table("users")
