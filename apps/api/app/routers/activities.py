from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.achievements import evaluate_achievements
from app.db import get_db
from app.models import ActivityLog, GameEvent, GameEventType, User
from app.routers.auth import current_user, require_csrf

router = APIRouter(prefix="/api/v1/activities", tags=["activity journal"])


class ActivityCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    life_area: str = Field(min_length=1, max_length=32)
    note: str | None = Field(default=None, max_length=5000)
    duration_minutes: int | None = Field(default=None, ge=0, le=1440)
    occurred_at: datetime | None = None


class ActivityUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    life_area: str | None = Field(default=None, min_length=1, max_length=32)
    note: str | None = Field(default=None, max_length=5000)
    duration_minutes: int | None = Field(default=None, ge=0, le=1440)
    occurred_at: datetime | None = None


def _snapshot(item: ActivityLog) -> dict[str, object]:
    return {
        "title": item.title,
        "life_area": item.life_area,
        "note": item.note,
        "duration_minutes": item.duration_minutes,
        "occurred_at": item.occurred_at.isoformat(),
    }


def _payload(item: ActivityLog) -> dict[str, object]:
    return {
        "id": str(item.id),
        **_snapshot(item),
        "created_at": item.created_at.isoformat(),
        "updated_at": item.updated_at.isoformat(),
        "version": item.version,
        "deleted_at": item.deleted_at.isoformat() if item.deleted_at else None,
    }


def _owned_activity(
    db: Session,
    *,
    user_id: uuid.UUID,
    activity_id: uuid.UUID,
    lock: bool = False,
) -> ActivityLog:
    statement = select(ActivityLog).where(
        ActivityLog.id == activity_id,
        ActivityLog.user_id == user_id,
    )
    if lock:
        statement = statement.with_for_update()
    item = db.scalar(statement)
    if item is None:
        raise HTTPException(status_code=404, detail="Activity not found")
    return item


def _validate_occurred_at(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise HTTPException(status_code=422, detail="occurred_at must include a timezone")
    return value


@router.get("")
def list_activities(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    filters = (ActivityLog.user_id == user.id, ActivityLog.deleted_at.is_(None))
    total_count = db.scalar(select(func.count(ActivityLog.id)).where(*filters)) or 0
    items = db.scalars(select(ActivityLog).where(*filters).order_by(ActivityLog.occurred_at.desc(), ActivityLog.id.desc()).offset(offset).limit(limit)).all()
    return {"items": [_payload(item) for item in items], "total_count": total_count, "has_more": offset + len(items) < total_count, "limit": limit, "offset": offset}


@router.get("/deleted")
def list_deleted_activities(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    filters = (ActivityLog.user_id == user.id, ActivityLog.deleted_at.is_not(None))
    total_count = db.scalar(select(func.count(ActivityLog.id)).where(*filters)) or 0
    items = db.scalars(select(ActivityLog).where(*filters).order_by(ActivityLog.deleted_at.desc(), ActivityLog.id.desc()).offset(offset).limit(limit)).all()
    return {"items": [_payload(item) for item in items], "total_count": total_count, "has_more": offset + len(items) < total_count, "limit": limit, "offset": offset}


@router.post("", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_csrf)])
def create_activity(
    payload: ActivityCreate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    title = payload.title.strip()
    area = payload.life_area.strip().casefold()
    if not title or not area:
        raise HTTPException(status_code=422, detail="Activity title and life area cannot be blank")
    occurred_at = _validate_occurred_at(payload.occurred_at) if payload.occurred_at else datetime.now(UTC)
    # Serialize achievement progress with mission completion.
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    item = ActivityLog(
        user_id=user.id,
        title=title,
        life_area=area,
        note=payload.note,
        duration_minutes=payload.duration_minutes,
        occurred_at=occurred_at,
    )
    db.add(item)
    db.flush()
    db.add(
        GameEvent(
            user_id=user.id,
            event_type=GameEventType.ACTIVITY_CREATED,
            aggregate_id=item.id,
            payload={"after": _snapshot(item), "version": item.version},
        )
    )
    evaluate_achievements(db, user.id)
    db.commit()
    db.refresh(item)
    return _payload(item)


@router.patch("/{activity_id}", dependencies=[Depends(require_csrf)])
def update_activity(
    activity_id: uuid.UUID,
    payload: ActivityUpdate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    if not payload.model_fields_set:
        raise HTTPException(status_code=422, detail="At least one field must be provided")
    item = _owned_activity(db, user_id=user.id, activity_id=activity_id, lock=True)
    if item.deleted_at is not None:
        raise HTTPException(status_code=409, detail="Deleted activities cannot be edited")

    before = _snapshot(item)
    if "title" in payload.model_fields_set:
        title = (payload.title or "").strip()
        if not title:
            raise HTTPException(status_code=422, detail="Activity title cannot be blank")
        item.title = title
    if "life_area" in payload.model_fields_set:
        area = (payload.life_area or "").strip().casefold()
        if not area:
            raise HTTPException(status_code=422, detail="Activity life area cannot be blank")
        item.life_area = area
    if "note" in payload.model_fields_set:
        item.note = payload.note
    if "duration_minutes" in payload.model_fields_set:
        item.duration_minutes = payload.duration_minutes
    if "occurred_at" in payload.model_fields_set:
        if payload.occurred_at is None:
            raise HTTPException(status_code=422, detail="occurred_at cannot be null")
        item.occurred_at = _validate_occurred_at(payload.occurred_at)

    item.version += 1
    item.updated_at = datetime.now(UTC)
    after = _snapshot(item)
    db.add(
        GameEvent(
            user_id=user.id,
            event_type=GameEventType.ACTIVITY_UPDATED,
            aggregate_id=item.id,
            payload={"before": before, "after": after, "version": item.version},
        )
    )
    db.commit()
    db.refresh(item)
    return _payload(item)


@router.delete("/{activity_id}", dependencies=[Depends(require_csrf)])
def delete_activity(
    activity_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    item = _owned_activity(db, user_id=user.id, activity_id=activity_id, lock=True)
    if item.deleted_at is not None:
        return {"id": str(item.id), "deleted": True, "already_deleted": True}
    snapshot = _snapshot(item)
    now = datetime.now(UTC)
    item.deleted_at = now
    item.updated_at = now
    item.version += 1
    db.add(
        GameEvent(
            user_id=user.id,
            event_type=GameEventType.ACTIVITY_DELETED,
            aggregate_id=item.id,
            payload={"before": snapshot, "version": item.version, "deleted_at": now.isoformat()},
        )
    )
    db.commit()
    return {"id": str(item.id), "deleted": True, "already_deleted": False}


@router.post("/{activity_id}/restore", dependencies=[Depends(require_csrf)])
def restore_activity(
    activity_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    item = _owned_activity(db, user_id=user.id, activity_id=activity_id, lock=True)
    if item.deleted_at is None:
        return {"id": str(item.id), "deleted": False, "already_restored": True}
    now = datetime.now(UTC)
    item.deleted_at = None
    item.updated_at = now
    item.version += 1
    db.add(
        GameEvent(
            user_id=user.id,
            event_type=GameEventType.ACTIVITY_RESTORED,
            aggregate_id=item.id,
            payload={"after": _snapshot(item), "version": item.version},
        )
    )
    db.commit()
    db.refresh(item)
    return _payload(item)
