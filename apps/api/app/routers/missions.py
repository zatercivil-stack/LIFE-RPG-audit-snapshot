from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.achievements import evaluate_achievements
from app.daily_missions import DAILY_XP_REWARD, ensure_daily_occurrences
from app.db import get_db
from app.game_engine import GameRuleViolation, complete_occurrence
from app.models import (
    Difficulty,
    GameEvent,
    GameEventType,
    MissionDefinition,
    MissionOccurrence,
    MissionStatus,
    MissionType,
    OccurrenceSubtask,
    SubtaskDefinition,
    User,
)
from app.routers.auth import current_user, require_csrf

router = APIRouter(prefix="/api/v1/missions", tags=["missions"])

# Provisional server-owned rewards; balance is a playtesting parameter.
XP_REWARDS = {
    MissionType.MAIN: 100,
    MissionType.SIDE: 25,
    MissionType.DAILY: DAILY_XP_REWARD,
    MissionType.CHALLENGE: 50,
}


class SubtaskInput(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    required: bool = False


class MissionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=5000)
    mission_type: MissionType = MissionType.SIDE
    life_area: str = Field(min_length=1, max_length=32)
    location_latitude: float | None = Field(default=None, ge=-90, le=90)
    location_longitude: float | None = Field(default=None, ge=-180, le=180)
    difficulty: Difficulty = Difficulty.NORMAL
    requires_all_subtasks: bool = False
    subtasks: list[SubtaskInput] = Field(default_factory=list, max_length=50)


class MissionDefinitionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=5000)
    life_area: str | None = Field(default=None, min_length=1, max_length=32)
    location_latitude: float | None = Field(default=None, ge=-90, le=90)
    location_longitude: float | None = Field(default=None, ge=-180, le=180)
    difficulty: Difficulty | None = None
    requires_all_subtasks: bool | None = None
    subtasks: list[SubtaskInput] | None = Field(default=None, max_length=50)


def _mission_payload(occurrence: MissionOccurrence) -> dict[str, object]:
    return {
        "id": str(occurrence.id),
        "definition_id": str(occurrence.definition_id),
        "definition_archived": occurrence.definition.is_archived if occurrence.definition else False,
        "definition_version": occurrence.definition_version_snapshot,
        "definition": {
            "title": occurrence.definition.title,
            "description": occurrence.definition.description,
            "life_area": occurrence.definition.life_area,
            "location_latitude": occurrence.definition.location_latitude,
            "location_longitude": occurrence.definition.location_longitude,
            "difficulty": occurrence.definition.difficulty.value,
            "requires_all_subtasks": occurrence.definition.requires_all_subtasks,
            "is_archived": occurrence.definition.is_archived,
            "version": occurrence.definition.definition_version,
        } if occurrence.definition else None,
        "requires_all_subtasks": occurrence.requires_all_subtasks_snapshot,
        "title": occurrence.title_snapshot,
        "description": occurrence.description_snapshot,
        "type": occurrence.mission_type_snapshot.value,
        "life_area": occurrence.life_area_snapshot,
        "difficulty": occurrence.difficulty_snapshot.value,
        "status": occurrence.status.value,
        "xp_award": occurrence.xp_award,
        "location_latitude": occurrence.location_latitude,
        "location_longitude": occurrence.location_longitude,
        "created_at": occurrence.created_at.isoformat(),
        "local_date": occurrence.local_date.isoformat() if occurrence.local_date else None,
        "timezone": occurrence.timezone_snapshot,
        "due_at": occurrence.due_at.isoformat() if occurrence.due_at else None,
        "started_at": occurrence.started_at.isoformat() if occurrence.started_at else None,
        "completed_at": occurrence.completed_at.isoformat() if occurrence.completed_at else None,
        "subtasks": [
            {
                "id": str(item.id),
                "title": item.title_snapshot,
                "required": item.is_required,
                "completed": item.is_completed,
            }
            for item in occurrence.subtasks
        ],
    }


def _owned_definition(
    db: Session,
    *,
    user_id: uuid.UUID,
    definition_id: uuid.UUID,
    lock: bool = False,
) -> MissionDefinition:
    statement = select(MissionDefinition).where(
        MissionDefinition.id == definition_id,
        MissionDefinition.user_id == user_id,
    )
    if lock:
        statement = statement.with_for_update()
    definition = db.scalar(statement)
    if definition is None:
        raise HTTPException(status_code=404, detail="Mission definition not found")
    return definition


def _owned_occurrence(
    db: Session,
    *,
    user_id: uuid.UUID,
    occurrence_id: uuid.UUID,
    lock: bool = False,
) -> MissionOccurrence:
    statement = (
        select(MissionOccurrence)
        .options(selectinload(MissionOccurrence.subtasks), selectinload(MissionOccurrence.definition))
        .where(
            MissionOccurrence.id == occurrence_id,
            MissionOccurrence.user_id == user_id,
        )
    )
    if lock:
        statement = statement.with_for_update()
    occurrence = db.scalar(statement)
    if occurrence is None:
        raise HTTPException(status_code=404, detail="Mission not found")
    return occurrence


@router.get("")
def list_missions(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ensure_daily_occurrences(db, user_id=user.id)
    db.commit()
    filters = MissionOccurrence.user_id == user.id
    total_count = db.scalar(select(func.count(MissionOccurrence.id)).where(filters)) or 0
    occurrences = db.scalars(
        select(MissionOccurrence)
        .options(selectinload(MissionOccurrence.subtasks), selectinload(MissionOccurrence.definition))
        .where(filters)
        .order_by(MissionOccurrence.created_at.desc(), MissionOccurrence.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {"items": [_mission_payload(item) for item in occurrences], "total_count": total_count, "has_more": offset + len(occurrences) < total_count, "limit": limit, "offset": offset}


@router.patch(
    "/definitions/{definition_id}",
    dependencies=[Depends(require_csrf)],
)
def update_mission_definition(
    definition_id: uuid.UUID,
    payload: MissionDefinitionUpdate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    if not payload.model_fields_set:
        raise HTTPException(status_code=422, detail="At least one field must be provided")

    # Keep the same lock order as daily reconciliation: player first, then definition.
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    definition = _owned_definition(
        db,
        user_id=user.id,
        definition_id=definition_id,
        lock=True,
    )
    if definition.is_archived:
        raise HTTPException(status_code=409, detail="Archived mission definitions cannot be edited")

    if "title" in payload.model_fields_set:
        title = (payload.title or "").strip()
        if not title:
            raise HTTPException(status_code=422, detail="Mission title cannot be blank")
        definition.title = title
    if "description" in payload.model_fields_set:
        definition.description = payload.description
    if "life_area" in payload.model_fields_set:
        life_area = (payload.life_area or "").strip()
        if not life_area:
            raise HTTPException(status_code=422, detail="Life area cannot be blank")
        definition.life_area = life_area
    if ("location_latitude" in payload.model_fields_set) != ("location_longitude" in payload.model_fields_set):
        raise HTTPException(status_code=422, detail="Latitude and longitude must be provided together")
    if "location_latitude" in payload.model_fields_set:
        definition.location_latitude = payload.location_latitude
        definition.location_longitude = payload.location_longitude
    if payload.difficulty is not None:
        definition.difficulty = payload.difficulty
    if payload.requires_all_subtasks is not None:
        definition.requires_all_subtasks = payload.requires_all_subtasks

    if payload.subtasks is not None:
        normalized_subtasks = []
        for subtask in payload.subtasks:
            title = subtask.title.strip()
            if not title:
                raise HTTPException(status_code=422, detail="Subtask title cannot be blank")
            normalized_subtasks.append((title, subtask.required))
        db.execute(
            delete(SubtaskDefinition).where(
                SubtaskDefinition.user_id == user.id,
                SubtaskDefinition.mission_definition_id == definition.id,
            )
        )
        db.flush()
        for index, (title, required) in enumerate(normalized_subtasks):
            db.add(
                SubtaskDefinition(
                    user_id=user.id,
                    mission_definition_id=definition.id,
                    title=title,
                    sort_order=index,
                    is_required=required,
                )
            )

    definition.definition_version += 1
    updated_occurrences = 0
    if definition.mission_type != MissionType.DAILY:
        active_occurrences = db.scalars(
            select(MissionOccurrence)
            .where(
                MissionOccurrence.user_id == user.id,
                MissionOccurrence.definition_id == definition.id,
                MissionOccurrence.status.in_([MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS]),
            )
            .with_for_update()
        ).all()
        for occurrence in active_occurrences:
            occurrence.title_snapshot = definition.title
            occurrence.description_snapshot = definition.description
            occurrence.life_area_snapshot = definition.life_area
            occurrence.difficulty_snapshot = definition.difficulty
            occurrence.location_latitude = definition.location_latitude
            occurrence.location_longitude = definition.location_longitude
            occurrence.definition_version_snapshot = definition.definition_version
            updated_occurrences += 1

    db.add(
        GameEvent(
            user_id=user.id,
            event_type=GameEventType.MISSION_DEFINITION_UPDATED,
            aggregate_id=definition.id,
            payload={
                "definition_version": definition.definition_version,
                "updated_occurrences": updated_occurrences,
                "subtask_template_replaced": payload.subtasks is not None,
            },
        )
    )
    db.commit()
    return {
        "id": str(definition.id),
        "title": definition.title,
        "description": definition.description,
        "mission_type": definition.mission_type.value,
        "life_area": definition.life_area,
        "location_latitude": definition.location_latitude,
        "location_longitude": definition.location_longitude,
        "difficulty": definition.difficulty.value,
        "requires_all_subtasks": definition.requires_all_subtasks,
        "definition_version": definition.definition_version,
        "is_archived": definition.is_archived,
        "updated_occurrences": updated_occurrences,
    }


@router.post(
    "/definitions/{definition_id}/archive",
    dependencies=[Depends(require_csrf)],
)
def archive_mission_definition(
    definition_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    definition = _owned_definition(
        db,
        user_id=user.id,
        definition_id=definition_id,
        lock=True,
    )
    if not definition.is_archived:
        definition.is_archived = True
        definition.definition_version += 1
        db.add(
            GameEvent(
                user_id=user.id,
                event_type=GameEventType.MISSION_DEFINITION_ARCHIVED,
                aggregate_id=definition.id,
                payload={"definition_version": definition.definition_version},
            )
        )
        db.commit()
    return {
        "id": str(definition.id),
        "is_archived": definition.is_archived,
        "definition_version": definition.definition_version,
    }


@router.post("", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_csrf)])
def create_mission(
    payload: MissionCreate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Mission title cannot be blank")
    if (payload.location_latitude is None) != (payload.location_longitude is None):
        raise HTTPException(status_code=422, detail="Latitude and longitude must be provided together")
    base_xp = XP_REWARDS[payload.mission_type]
    definition = MissionDefinition(
        user_id=user.id,
        title=title,
        description=payload.description,
        mission_type=payload.mission_type,
        life_area=payload.life_area,
        difficulty=payload.difficulty,
        base_xp=base_xp,
        location_latitude=payload.location_latitude,
        location_longitude=payload.location_longitude,
        requires_all_subtasks=payload.requires_all_subtasks,
    )
    db.add(definition)
    db.flush()
    for index, subtask in enumerate(payload.subtasks):
        db.add(
            SubtaskDefinition(
                user_id=user.id,
                mission_definition_id=definition.id,
                title=subtask.title.strip(),
                sort_order=index,
                is_required=subtask.required,
            )
        )
    db.flush()

    if payload.mission_type == MissionType.DAILY:
        ensure_daily_occurrences(db, user_id=user.id)
        occurrence = db.scalar(
            select(MissionOccurrence).where(
                MissionOccurrence.user_id == user.id,
                MissionOccurrence.definition_id == definition.id,
                MissionOccurrence.occurrence_key.like("daily:%"),
            )
        )
        if occurrence is None:
            raise HTTPException(status_code=500, detail="Daily occurrence could not be generated")
    else:
        occurrence = MissionOccurrence(
            user_id=user.id,
            definition_id=definition.id,
            occurrence_key=f"manual:{uuid.uuid4()}",
            title_snapshot=title,
            description_snapshot=payload.description,
            mission_type_snapshot=payload.mission_type,
            life_area_snapshot=payload.life_area,
            difficulty_snapshot=payload.difficulty,
            xp_award=base_xp,
            location_latitude=payload.location_latitude,
            location_longitude=payload.location_longitude,
            requires_all_subtasks_snapshot=payload.requires_all_subtasks,
            definition_version_snapshot=definition.definition_version,
            timezone_snapshot="UTC",
        )
        db.add(occurrence)
        db.flush()
        for subtask in payload.subtasks:
            db.add(
                OccurrenceSubtask(
                    user_id=user.id,
                    occurrence_id=occurrence.id,
                    title_snapshot=subtask.title.strip(),
                    is_required=subtask.required,
                )
            )
    if payload.mission_type != MissionType.DAILY:
        db.add(
            GameEvent(
                user_id=user.id,
                event_type=GameEventType.MISSION_CREATED,
                aggregate_id=occurrence.id,
                payload={"definition_id": str(definition.id)},
            )
        )
    db.commit()
    return _mission_payload(_owned_occurrence(db, user_id=user.id, occurrence_id=occurrence.id))


@router.post("/{occurrence_id}/start", dependencies=[Depends(require_csrf)])
def start_mission(
    occurrence_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ensure_daily_occurrences(db, user_id=user.id)
    db.commit()
    occurrence = _owned_occurrence(db, user_id=user.id, occurrence_id=occurrence_id, lock=True)
    if occurrence.status == MissionStatus.AVAILABLE:
        now = datetime.now(UTC)
        occurrence.status = MissionStatus.IN_PROGRESS
        occurrence.started_at = now
        db.add(
            GameEvent(
                user_id=user.id,
                event_type=GameEventType.MISSION_STARTED,
                aggregate_id=occurrence.id,
                payload={},
                occurred_at=now,
            )
        )
        db.commit()
    elif occurrence.status != MissionStatus.IN_PROGRESS:
        raise HTTPException(status_code=409, detail="Mission cannot be started in its current state")
    return _mission_payload(_owned_occurrence(db, user_id=user.id, occurrence_id=occurrence.id))


@router.post("/{occurrence_id}/subtasks/{subtask_id}/complete", dependencies=[Depends(require_csrf)])
def complete_subtask(
    occurrence_id: uuid.UUID,
    subtask_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ensure_daily_occurrences(db, user_id=user.id)
    db.commit()
    occurrence = _owned_occurrence(db, user_id=user.id, occurrence_id=occurrence_id, lock=True)
    if occurrence.status not in {MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS}:
        raise HTTPException(status_code=409, detail="Subtasks are locked for this mission")
    subtask = db.scalar(
        select(OccurrenceSubtask).where(
            OccurrenceSubtask.id == subtask_id,
            OccurrenceSubtask.user_id == user.id,
            OccurrenceSubtask.occurrence_id == occurrence.id,
        )
    )
    if subtask is None:
        raise HTTPException(status_code=404, detail="Subtask not found")
    if not subtask.is_completed:
        subtask.is_completed = True
        subtask.completed_at = datetime.now(UTC)
        db.commit()
    return _mission_payload(_owned_occurrence(db, user_id=user.id, occurrence_id=occurrence.id))


@router.post("/{occurrence_id}/complete", dependencies=[Depends(require_csrf)])
def finish_mission(
    occurrence_id: uuid.UUID,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    if not idempotency_key:
        raise HTTPException(status_code=400, detail="Idempotency-Key header is required")
    ensure_daily_occurrences(db, user_id=user.id)
    db.commit()
    # Serialize per-player progress changes before locking a mission occurrence.
    # This gives achievement evaluation a consistent snapshot and avoids
    # concurrent requests inserting the same unlock.
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    try:
        result = complete_occurrence(
            db,
            user_id=user.id,
            occurrence_id=occurrence_id,
            idempotency_key=idempotency_key,
        )
        # The request dependency may already have opened a read transaction.
        # Persist the engine mutation before returning the completed occurrence.
        if not result.replayed:
            evaluate_achievements(db, user.id)
        db.commit()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GameRuleViolation as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    occurrence = _owned_occurrence(db, user_id=user.id, occurrence_id=occurrence_id)
    payload = _mission_payload(occurrence)
    payload["completion"] = {
        "event_id": str(result.event_id),
        "xp_awarded": result.xp_awarded,
        "replayed": result.replayed,
    }
    return payload


@router.post("/{occurrence_id}/cancel", dependencies=[Depends(require_csrf)])
def cancel_mission(
    occurrence_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ensure_daily_occurrences(db, user_id=user.id)
    db.commit()
    occurrence = _owned_occurrence(db, user_id=user.id, occurrence_id=occurrence_id, lock=True)
    if occurrence.status not in {MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS}:
        raise HTTPException(status_code=409, detail="Mission cannot be cancelled in its current state")
    occurrence.status = MissionStatus.CANCELLED
    db.add(
        GameEvent(
            user_id=user.id,
            event_type=GameEventType.MISSION_CANCELLED,
            aggregate_id=occurrence.id,
            payload={},
        )
    )
    db.commit()
    return _mission_payload(_owned_occurrence(db, user_id=user.id, occurrence_id=occurrence.id))
