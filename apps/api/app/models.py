from __future__ import annotations

import enum
import uuid
from datetime import UTC, date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utc_now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class MissionType(enum.StrEnum):
    MAIN = "main"
    SIDE = "side"
    DAILY = "daily"
    CHALLENGE = "challenge"


class MissionStatus(enum.StrEnum):
    AVAILABLE = "available"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class Difficulty(enum.StrEnum):
    EASY = "easy"
    NORMAL = "normal"
    HARD = "hard"
    ELITE = "elite"


class GameEventType(enum.StrEnum):
    MISSION_CREATED = "mission.created"
    MISSION_STARTED = "mission.started"
    MISSION_COMPLETED = "mission.completed"
    MISSION_CANCELLED = "mission.cancelled"
    MISSION_EXPIRED = "mission.expired"
    MISSION_DEFINITION_UPDATED = "mission.definition.updated"
    MISSION_DEFINITION_ARCHIVED = "mission.definition.archived"
    ACTIVITY_CREATED = "activity.created"
    ACTIVITY_UPDATED = "activity.updated"
    ACTIVITY_DELETED = "activity.deleted"
    ACTIVITY_RESTORED = "activity.restored"
    XP_CORRECTED = "xp.corrected"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("normalized_login", name="uq_users_normalized_login"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    normalized_login: Mapped[str] = mapped_column(String(190), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    settings: Mapped[UserSettings] = relationship(back_populates="user", uselist=False)
    missions: Mapped[list[MissionDefinition]] = relationship(back_populates="user")


class UserSettings(Base):
    __tablename__ = "user_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    locale: Mapped[str] = mapped_column(String(12), default="ru-RU", nullable=False)
    display_name: Mapped[str] = mapped_column(String(80), default="Player", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    user: Mapped[User] = relationship(back_populates="settings")


class MissionDefinition(Base):
    __tablename__ = "mission_definitions"
    __table_args__ = (
        UniqueConstraint("user_id", "id", name="uq_mission_definitions_owner_id"),
        CheckConstraint("base_xp >= 0", name="ck_mission_definitions_base_xp_nonnegative"),
        CheckConstraint("(location_latitude IS NULL) = (location_longitude IS NULL)", name="ck_mission_definitions_location_pair"),
        CheckConstraint("location_latitude IS NULL OR (location_latitude BETWEEN -90 AND 90 AND location_longitude BETWEEN -180 AND 180)", name="ck_mission_definitions_location_range"),
        Index("ix_mission_definitions_owner_archived", "user_id", "is_archived"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    mission_type: Mapped[MissionType] = mapped_column(Enum(MissionType, native_enum=False, length=24, values_callable=lambda items: [item.value for item in items]), nullable=False)
    life_area: Mapped[str] = mapped_column(String(32), nullable=False)
    difficulty: Mapped[Difficulty] = mapped_column(Enum(Difficulty, native_enum=False, length=16, values_callable=lambda items: [item.value for item in items]), default=Difficulty.NORMAL, nullable=False)
    base_xp: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    location_latitude: Mapped[float | None] = mapped_column(Float)
    location_longitude: Mapped[float | None] = mapped_column(Float)
    requires_all_subtasks: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    definition_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    user: Mapped[User] = relationship(back_populates="missions")
    occurrences: Mapped[list[MissionOccurrence]] = relationship(back_populates="definition")


class MissionOccurrence(Base):
    __tablename__ = "mission_occurrences"
    __table_args__ = (
        UniqueConstraint("user_id", "id", name="uq_mission_occurrences_owner_id"),
        UniqueConstraint("user_id", "definition_id", "occurrence_key", name="uq_mission_occurrences_schedule_slot"),
        ForeignKeyConstraint(["user_id", "definition_id"], ["mission_definitions.user_id", "mission_definitions.id"], ondelete="RESTRICT", name="fk_occurrences_definition_owner"),
        CheckConstraint("xp_award >= 0", name="ck_occurrences_xp_nonnegative"),
        CheckConstraint("(location_latitude IS NULL) = (location_longitude IS NULL)", name="ck_occurrences_location_pair"),
        CheckConstraint("location_latitude IS NULL OR (location_latitude BETWEEN -90 AND 90 AND location_longitude BETWEEN -180 AND 180)", name="ck_occurrences_location_range"),
        Index("ix_occurrences_owner_status_due", "user_id", "status", "due_at"),
        Index(
            "ix_occurrences_owner_map_coordinates",
            "user_id",
            "location_latitude",
            "location_longitude",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    definition_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    occurrence_key: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[MissionStatus] = mapped_column(Enum(MissionStatus, native_enum=False, length=24, values_callable=lambda items: [item.value for item in items]), default=MissionStatus.AVAILABLE, nullable=False)
    title_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    description_snapshot: Mapped[str | None] = mapped_column(Text)
    mission_type_snapshot: Mapped[MissionType] = mapped_column(Enum(MissionType, native_enum=False, length=24, values_callable=lambda items: [item.value for item in items]), nullable=False)
    life_area_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    difficulty_snapshot: Mapped[Difficulty] = mapped_column(Enum(Difficulty, native_enum=False, length=16, values_callable=lambda items: [item.value for item in items]), nullable=False)
    xp_award: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    location_latitude: Mapped[float | None] = mapped_column(Float)
    location_longitude: Mapped[float | None] = mapped_column(Float)
    requires_all_subtasks_snapshot: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    definition_version_snapshot: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    local_date: Mapped[date | None] = mapped_column(Date)
    timezone_snapshot: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    available_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    definition: Mapped[MissionDefinition] = relationship(back_populates="occurrences")
    subtasks: Mapped[list[OccurrenceSubtask]] = relationship(back_populates="occurrence")


class SubtaskDefinition(Base):
    __tablename__ = "subtask_definitions"
    __table_args__ = (
        UniqueConstraint("user_id", "id", name="uq_subtask_definitions_owner_id"),
        ForeignKeyConstraint(["user_id", "mission_definition_id"], ["mission_definitions.user_id", "mission_definitions.id"], ondelete="CASCADE", name="fk_subtasks_definition_owner"),
        UniqueConstraint("mission_definition_id", "sort_order", name="uq_subtasks_order"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    mission_definition_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_required: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class OccurrenceSubtask(Base):
    __tablename__ = "occurrence_subtasks"
    __table_args__ = (
        ForeignKeyConstraint(["user_id", "occurrence_id"], ["mission_occurrences.user_id", "mission_occurrences.id"], ondelete="CASCADE", name="fk_occurrence_subtasks_occurrence_owner"),
        UniqueConstraint("occurrence_id", "source_subtask_id", name="uq_occurrence_subtask_source"),
        Index("ix_occurrence_subtasks_occurrence", "user_id", "occurrence_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    occurrence_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    source_subtask_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    title_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    is_required: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    occurrence: Mapped[MissionOccurrence] = relationship(back_populates="subtasks")


class GameEvent(Base):
    __tablename__ = "game_events"
    __table_args__ = (
        UniqueConstraint("user_id", "id", name="uq_game_events_owner_id"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_game_events_idempotency"),
        Index("ix_game_events_owner_occurred", "user_id", "occurred_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    event_type: Mapped[GameEventType] = mapped_column(Enum(GameEventType, native_enum=False, length=32, values_callable=lambda items: [item.value for item in items]), nullable=False)
    aggregate_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    schema_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    payload: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(160))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    xp_transactions: Mapped[list[XPTransaction]] = relationship(back_populates="source_event")


class XPTransaction(Base):
    __tablename__ = "xp_transactions"
    __table_args__ = (
        ForeignKeyConstraint(["user_id", "source_event_id"], ["game_events.user_id", "game_events.id"], ondelete="RESTRICT", name="fk_xp_transactions_event_owner"),
        CheckConstraint("amount <> 0", name="ck_xp_transactions_nonzero"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_xp_transactions_idempotency"),
        Index("ix_xp_transactions_owner_created", "user_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    source_event_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    transaction_kind: Mapped[str] = mapped_column(String(24), nullable=False)
    correction_of_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("xp_transactions.id", ondelete="RESTRICT"))
    reason: Mapped[str | None] = mapped_column(String(500))
    idempotency_key: Mapped[str] = mapped_column(String(160), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    source_event: Mapped[GameEvent] = relationship(back_populates="xp_transactions")


class ActivityLog(Base):
    __tablename__ = "activity_logs"
    __table_args__ = (Index("ix_activity_logs_owner_occurred", "user_id", "occurred_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    life_area: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    duration_minutes: Mapped[int | None] = mapped_column(Integer)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AchievementUnlock(Base):
    __tablename__ = "achievement_unlocks"
    __table_args__ = (
        UniqueConstraint("user_id", "achievement_key", name="uq_achievement_unlocks_owner_key"),
        Index("ix_achievement_unlocks_owner_unlocked", "user_id", "unlocked_at"),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    achievement_key: Mapped[str] = mapped_column(String(64), nullable=False)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_auth_sessions_token_hash"),
        Index("ix_auth_sessions_user_expiry", "user_id", "expires_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    csrf_token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
