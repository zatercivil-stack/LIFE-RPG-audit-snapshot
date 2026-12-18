from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    GameEvent,
    GameEventType,
    MissionDefinition,
    MissionOccurrence,
    MissionStatus,
    MissionType,
    OccurrenceSubtask,
    SubtaskDefinition,
    User,
    UserSettings,
)

DAILY_XP_REWARD = 10


def local_day_window(timezone_name: str, local_date: date) -> tuple[datetime, datetime]:
    """Return UTC instants for the start and exclusive end of an IANA local day."""
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Unknown IANA timezone: {timezone_name}") from exc

    next_date = local_date + timedelta(days=1)
    start_local = datetime.combine(local_date, time.min, tzinfo=zone)
    end_local = datetime.combine(next_date, time.min, tzinfo=zone)
    return start_local.astimezone(UTC), end_local.astimezone(UTC)


def ensure_daily_occurrences(
    db: Session,
    *,
    user_id,
    now: datetime | None = None,
) -> list[MissionOccurrence]:
    """Expire missed daily slots and create today's slots exactly once per definition."""
    instant = (now or datetime.now(UTC)).astimezone(UTC)
    # Serialize reconciliation for this player. PostgreSQL honors this row lock,
    # preventing concurrent requests from racing to create the same local-day slot.
    user = db.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None:
        return []
    settings = db.get(UserSettings, user_id)
    timezone_name = settings.timezone if settings else "UTC"
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Unknown IANA timezone: {timezone_name}") from exc

    local_today = instant.astimezone(zone).date()
    missed = db.scalars(
        select(MissionOccurrence)
        .where(
            MissionOccurrence.user_id == user_id,
            MissionOccurrence.mission_type_snapshot == MissionType.DAILY,
            MissionOccurrence.status.in_([MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS]),
            MissionOccurrence.due_at <= instant,
        )
        .with_for_update()
    ).all()
    for occurrence in missed:
        occurrence.status = MissionStatus.EXPIRED
        db.add(
            GameEvent(
                user_id=user_id,
                event_type=GameEventType.MISSION_EXPIRED,
                aggregate_id=occurrence.id,
                payload={
                    "local_date": occurrence.local_date.isoformat() if occurrence.local_date else None,
                    "timezone": occurrence.timezone_snapshot,
                },
                occurred_at=instant,
            )
        )

    definitions = db.scalars(
        select(MissionDefinition)
        .where(
            MissionDefinition.user_id == user_id,
            MissionDefinition.mission_type == MissionType.DAILY,
            MissionDefinition.is_archived.is_(False),
        )
        .order_by(MissionDefinition.created_at.asc())
    ).all()

    created: list[MissionOccurrence] = []
    for definition in definitions:
        latest_date = db.scalar(
            select(func.max(MissionOccurrence.local_date)).where(
                MissionOccurrence.user_id == user_id,
                MissionOccurrence.definition_id == definition.id,
                MissionOccurrence.mission_type_snapshot == MissionType.DAILY,
            )
        )
        if latest_date is None:
            created_at = definition.created_at
            if created_at.tzinfo is None:  # SQLite test adapter drops timezone metadata.
                created_at = created_at.replace(tzinfo=UTC)
            first_date = created_at.astimezone(zone).date()
        else:
            first_date = latest_date + timedelta(days=1)

        # Backfill every missed local calendar slot as Expired. A long server
        # outage never silently erases history or invents a completion.
        slot_date = first_date
        while slot_date <= local_today:
            occurrence_key = f"daily:{slot_date.isoformat()}"
            day_start, day_end = local_day_window(timezone_name, slot_date)
            is_missed = slot_date < local_today
            occurrence = MissionOccurrence(
                user_id=user_id,
                definition_id=definition.id,
                occurrence_key=occurrence_key,
                status=MissionStatus.EXPIRED if is_missed else MissionStatus.AVAILABLE,
                title_snapshot=definition.title,
                description_snapshot=definition.description,
                mission_type_snapshot=MissionType.DAILY,
                life_area_snapshot=definition.life_area,
                difficulty_snapshot=definition.difficulty,
                xp_award=DAILY_XP_REWARD,
                location_latitude=definition.location_latitude,
                location_longitude=definition.location_longitude,
                requires_all_subtasks_snapshot=definition.requires_all_subtasks,
                definition_version_snapshot=definition.definition_version,
                local_date=slot_date,
                timezone_snapshot=timezone_name,
                available_at=day_start,
                due_at=day_end,
            )
            db.add(occurrence)
            db.flush()

            subtasks = db.scalars(
                select(SubtaskDefinition)
                .where(
                    SubtaskDefinition.user_id == user_id,
                    SubtaskDefinition.mission_definition_id == definition.id,
                )
                .order_by(SubtaskDefinition.sort_order.asc(), SubtaskDefinition.id.asc())
            ).all()
            for subtask in subtasks:
                db.add(
                    OccurrenceSubtask(
                        user_id=user_id,
                        occurrence_id=occurrence.id,
                        source_subtask_id=subtask.id,
                        title_snapshot=subtask.title,
                        is_required=subtask.is_required,
                    )
                )
            db.add(
                GameEvent(
                    user_id=user_id,
                    event_type=(
                        GameEventType.MISSION_EXPIRED if is_missed else GameEventType.MISSION_CREATED
                    ),
                    aggregate_id=occurrence.id,
                    payload={
                        "definition_id": str(definition.id),
                        "local_date": slot_date.isoformat(),
                        "timezone": timezone_name,
                        "recurring": True,
                        "backfilled": is_missed,
                    },
                    occurred_at=instant,
                )
            )
            created.append(occurrence)
            slot_date += timedelta(days=1)

    db.flush()
    return created
