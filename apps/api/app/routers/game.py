from __future__ import annotations

import uuid
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.achievements import evaluate_achievements
from app.daily_missions import ensure_daily_occurrences
from app.db import get_db
from app.models import (
    ActivityLog,
    GameEvent,
    GameEventType,
    MissionOccurrence,
    MissionStatus,
    User,
    UserSettings,
    XPTransaction,
)
from app.routers.auth import current_user, require_csrf

router = APIRouter(prefix="/api/v1/game", tags=["game"])


class XPCorrectionInput(BaseModel):
    amount: int = Field(gt=0, le=1_000_000)
    reason: str = Field(min_length=3, max_length=500)


def _xp_transaction_payload(transaction: XPTransaction) -> dict[str, object]:
    return {
        "id": str(transaction.id),
        "amount": transaction.amount,
        "kind": transaction.transaction_kind,
        "reason": transaction.reason,
        "correction_of_id": str(transaction.correction_of_id) if transaction.correction_of_id else None,
        "source_event_id": str(transaction.source_event_id),
        "created_at": transaction.created_at.isoformat(),
    }


@router.get("/overview")
def game_overview(
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    ensure_daily_occurrences(db, user_id=user.id)
    db.commit()
    total_xp = int(
        db.scalar(
            select(func.coalesce(func.sum(XPTransaction.amount), 0)).where(
                XPTransaction.user_id == user.id
            )
        )
        or 0
    )
    active_count = int(
        db.scalar(
            select(func.count()).select_from(MissionOccurrence).where(
                MissionOccurrence.user_id == user.id,
                MissionOccurrence.status.in_([MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS]),
            )
        )
        or 0
    )
    completed_count = int(
        db.scalar(
            select(func.count()).select_from(MissionOccurrence).where(
                MissionOccurrence.user_id == user.id,
                MissionOccurrence.status == MissionStatus.COMPLETED,
            )
        )
        or 0
    )
    settings = db.get(UserSettings, user.id)
    level = max(1, total_xp // 100 + 1)
    return {
        "player": {
            "id": str(user.id),
            "display_name": settings.display_name if settings else "Player",
            "timezone": settings.timezone if settings else "UTC",
            "level": level,
            "xp": total_xp,
            "xp_in_level": total_xp % 100,
            "xp_to_next_level": 100 - (total_xp % 100),
        },
        "active_missions": active_count,
        "completed_missions": completed_count,
    }



@router.get("/analytics")
def game_analytics(
    days: int = Query(default=30, ge=7, le=90),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    settings = db.get(UserSettings, user.id)
    timezone_name = settings.timezone if settings else "UTC"
    try:
        player_zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError:
        player_zone = ZoneInfo("UTC")
        timezone_name = "UTC"

    now_at = datetime.now(UTC)
    today = now_at.astimezone(player_zone).date()
    first_day = today - timedelta(days=days - 1)
    start_at = datetime.combine(first_day, time.min, tzinfo=player_zone).astimezone(UTC)
    daily = {
        (first_day + timedelta(days=offset)).isoformat(): {
            "date": (first_day + timedelta(days=offset)).isoformat(),
            "completed_missions": 0,
            "xp_awarded": 0,
            "xp_corrections": 0,
            "activities": 0,
            "activity_minutes": 0,
        }
        for offset in range(days)
    }

    completed = db.scalars(
        select(MissionOccurrence).where(
            MissionOccurrence.user_id == user.id,
            MissionOccurrence.status == MissionStatus.COMPLETED,
            MissionOccurrence.completed_at.is_not(None),
            MissionOccurrence.completed_at >= start_at,
            MissionOccurrence.completed_at <= now_at,
        )
    ).all()
    area_totals: dict[str, dict[str, int | str]] = {}
    type_totals: dict[str, int] = {}
    for mission in completed:
        local_date = mission.completed_at.astimezone(player_zone).date().isoformat()
        if local_date in daily:
            daily[local_date]["completed_missions"] += 1
        area = mission.life_area_snapshot
        area_row = area_totals.setdefault(area, {"life_area": area, "completed_missions": 0, "xp_awarded": 0})
        area_row["completed_missions"] = int(area_row["completed_missions"]) + 1
        area_row["xp_awarded"] = int(area_row["xp_awarded"]) + mission.xp_award
        mission_type = mission.mission_type_snapshot.value
        type_totals[mission_type] = type_totals.get(mission_type, 0) + 1

    transactions = db.scalars(
        select(XPTransaction).where(
            XPTransaction.user_id == user.id,
            XPTransaction.created_at >= start_at,
            XPTransaction.created_at <= now_at,
        )
    ).all()
    gross_awarded = 0
    corrections = 0
    for transaction in transactions:
        local_date = transaction.created_at.astimezone(player_zone).date().isoformat()
        if transaction.transaction_kind == "award" and transaction.amount > 0:
            gross_awarded += transaction.amount
            if local_date in daily:
                daily[local_date]["xp_awarded"] += transaction.amount
        elif transaction.transaction_kind == "correction" and transaction.amount < 0:
            corrections += abs(transaction.amount)
            if local_date in daily:
                daily[local_date]["xp_corrections"] += abs(transaction.amount)

    activities = db.scalars(
        select(ActivityLog).where(
            ActivityLog.user_id == user.id,
            ActivityLog.deleted_at.is_(None),
            ActivityLog.occurred_at >= start_at,
            ActivityLog.occurred_at <= now_at,
        )
    ).all()
    activity_minutes = 0
    for activity in activities:
        local_date = activity.occurred_at.astimezone(player_zone).date().isoformat()
        if local_date in daily:
            daily[local_date]["activities"] += 1
            minutes = activity.duration_minutes or 0
            daily[local_date]["activity_minutes"] += minutes
            activity_minutes += minutes

    active_count = int(
        db.scalar(
            select(func.count()).select_from(MissionOccurrence).where(
                MissionOccurrence.user_id == user.id,
                MissionOccurrence.status.in_([MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS]),
            )
        ) or 0
    )
    return {
        "days": days,
        "timezone": timezone_name,
        "from": first_day.isoformat(),
        "to": today.isoformat(),
        "summary": {
            "completed_missions": len(completed),
            "xp_awarded": gross_awarded,
            "xp_corrections": corrections,
            "net_xp": gross_awarded - corrections,
            "activities": len(activities),
            "activity_minutes": activity_minutes,
            "active_missions": active_count,
        },
        "daily": list(daily.values()),
        "by_area": sorted(area_totals.values(), key=lambda item: int(item["completed_missions"]), reverse=True),
        "by_type": [{"mission_type": key, "completed_missions": value} for key, value in sorted(type_totals.items(), key=lambda item: item[1], reverse=True)],
    }


@router.get("/achievements")
def list_achievements(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    # GET may materialize newly reached achievements; serialize it with writes.
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    items = evaluate_achievements(db, user.id)
    db.commit()
    return {"items": items, "unlocked_count": sum(1 for item in items if item["unlocked"]), "total_count": len(items)}


@router.get("/events")
def list_game_events(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    filters = GameEvent.user_id == user.id
    total_count = db.scalar(select(func.count(GameEvent.id)).where(filters)) or 0
    events = db.scalars(
        select(GameEvent)
        .where(filters)
        .order_by(GameEvent.occurred_at.desc(), GameEvent.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    items = [
        {
            "id": str(event.id),
            "type": event.event_type.value,
            "aggregate_id": str(event.aggregate_id),
            "schema_version": event.schema_version,
            "payload": event.payload,
            "occurred_at": event.occurred_at.isoformat(),
        }
        for event in events
    ]
    return {
        "items": items,
        "total_count": total_count,
        "has_more": offset + len(events) < total_count,
        "limit": limit,
        "offset": offset,
    }


@router.get("/xp-transactions")
def list_xp_transactions(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    filters = XPTransaction.user_id == user.id
    total_count = db.scalar(select(func.count(XPTransaction.id)).where(filters)) or 0
    transactions = db.scalars(select(XPTransaction).where(filters).order_by(XPTransaction.created_at.desc(), XPTransaction.id.desc()).offset(offset).limit(limit)).all()
    correction_totals = dict(
        db.execute(
            select(
                XPTransaction.correction_of_id,
                func.sum(XPTransaction.amount),
            )
            .where(
                XPTransaction.user_id == user.id,
                XPTransaction.transaction_kind == "correction",
                XPTransaction.correction_of_id.is_not(None),
            )
            .group_by(XPTransaction.correction_of_id)
        ).all()
    )
    items = []
    for transaction in transactions:
        item = _xp_transaction_payload(transaction)
        if transaction.transaction_kind == "award":
            item["remaining_award"] = max(
                0,
                transaction.amount + int(correction_totals.get(transaction.id, 0) or 0),
            )
        items.append(item)
    return {"items": items, "total_count": total_count, "has_more": offset + len(transactions) < total_count, "limit": limit, "offset": offset}


@router.post(
    "/xp-transactions/{transaction_id}/corrections",
    dependencies=[Depends(require_csrf)],
)
def correct_xp_transaction(
    transaction_id: uuid.UUID,
    payload: XPCorrectionInput,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    if not idempotency_key or len(idempotency_key) > 140:
        raise HTTPException(
            status_code=400,
            detail="Idempotency-Key header is required and must be at most 140 characters",
        )
    reason = payload.reason.strip()
    if len(reason) < 3:
        raise HTTPException(status_code=422, detail="A meaningful correction reason is required")

    transaction_key = f"correction:{idempotency_key}"
    event_key = f"xp-correction:{idempotency_key}"

    # Serialize corrections per player before checking the idempotency key.
    # Otherwise two concurrent requests can both observe no prior row and race
    # into the unique constraint after locking the same original award.
    db.scalar(select(User).where(User.id == user.id).with_for_update())

    prior = db.scalar(
        select(XPTransaction).where(
            XPTransaction.user_id == user.id,
            XPTransaction.idempotency_key == transaction_key,
        )
    )
    if prior is not None:
        if prior.correction_of_id != transaction_id or prior.transaction_kind != "correction":
            raise HTTPException(status_code=409, detail="Idempotency key was already used")
        result = _xp_transaction_payload(prior)
        result["replayed"] = True
        return result

    original = db.scalar(
        select(XPTransaction)
        .where(
            XPTransaction.id == transaction_id,
            XPTransaction.user_id == user.id,
        )
        .with_for_update()
    )
    if original is None:
        raise HTTPException(status_code=404, detail="XP transaction not found")
    if original.transaction_kind != "award" or original.amount <= 0 or original.correction_of_id is not None:
        raise HTTPException(status_code=409, detail="Only original positive XP awards can be corrected")

    already_corrected = int(
        db.scalar(
            select(func.coalesce(func.sum(XPTransaction.amount), 0)).where(
                XPTransaction.user_id == user.id,
                XPTransaction.correction_of_id == original.id,
                XPTransaction.transaction_kind == "correction",
            )
        )
        or 0
    )
    remaining = original.amount + already_corrected
    if payload.amount > remaining:
        raise HTTPException(
            status_code=409,
            detail=f"Correction exceeds the remaining award ({remaining} XP)",
        )

    now = datetime.now(UTC)
    event = GameEvent(
        user_id=user.id,
        event_type=GameEventType.XP_CORRECTED,
        aggregate_id=original.id,
        schema_version=1,
        payload={
            "original_transaction_id": str(original.id),
            "original_amount": original.amount,
            "correction_amount": -payload.amount,
            "reason": reason,
        },
        idempotency_key=event_key,
        occurred_at=now,
    )
    db.add(event)
    db.flush()

    correction = XPTransaction(
        user_id=user.id,
        source_event_id=event.id,
        amount=-payload.amount,
        transaction_kind="correction",
        correction_of_id=original.id,
        reason=reason,
        idempotency_key=transaction_key,
        created_at=now,
    )
    db.add(correction)
    db.commit()
    db.refresh(correction)

    result = _xp_transaction_payload(correction)
    result["replayed"] = False
    result["original_amount"] = original.amount
    result["remaining_award"] = remaining - payload.amount
    return result
