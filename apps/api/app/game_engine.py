import uuid
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    GameEvent,
    GameEventType,
    MissionOccurrence,
    MissionStatus,
    OccurrenceSubtask,
    XPTransaction,
)


class GameRuleViolation(Exception):
    """A requested game action violates the approved gameplay contract."""


class IdempotencyConflict(GameRuleViolation):
    """An idempotency key was reused for a different operation."""


@dataclass(frozen=True)
class CompletionResult:
    occurrence_id: uuid.UUID
    event_id: uuid.UUID
    xp_awarded: int
    replayed: bool


def complete_occurrence(
    db: Session,
    *,
    user_id: uuid.UUID,
    occurrence_id: uuid.UUID,
    idempotency_key: str,
) -> CompletionResult:
    if not idempotency_key or len(idempotency_key) > 160:
        raise ValueError("A valid idempotency key is required.")

    transaction = nullcontext() if db.in_transaction() else db.begin()
    with transaction:
        prior_event = db.scalar(
            select(GameEvent).where(
                GameEvent.user_id == user_id,
                GameEvent.idempotency_key == idempotency_key,
            )
        )
        if prior_event is not None:
            if (
                prior_event.event_type != GameEventType.MISSION_COMPLETED
                or prior_event.aggregate_id != occurrence_id
            ):
                raise IdempotencyConflict("Idempotency key belongs to another operation.")
            prior_xp = db.scalar(
                select(XPTransaction).where(XPTransaction.source_event_id == prior_event.id)
            )
            return CompletionResult(
                occurrence_id=occurrence_id,
                event_id=prior_event.id,
                xp_awarded=prior_xp.amount if prior_xp else 0,
                replayed=True,
            )

        occurrence = db.scalar(
            select(MissionOccurrence)
            .where(
                MissionOccurrence.id == occurrence_id,
                MissionOccurrence.user_id == user_id,
            )
            .with_for_update()
        )
        if occurrence is None:
            raise GameRuleViolation("Mission occurrence was not found.")

        # A concurrent retry may have completed while this request waited for the row lock.
        prior_event = db.scalar(
            select(GameEvent).where(
                GameEvent.user_id == user_id,
                GameEvent.idempotency_key == idempotency_key,
            )
        )
        if prior_event is not None:
            if (
                prior_event.event_type != GameEventType.MISSION_COMPLETED
                or prior_event.aggregate_id != occurrence_id
            ):
                raise IdempotencyConflict("Idempotency key belongs to another operation.")
            prior_xp = db.scalar(
                select(XPTransaction).where(XPTransaction.source_event_id == prior_event.id)
            )
            return CompletionResult(
                occurrence_id=occurrence_id,
                event_id=prior_event.id,
                xp_awarded=prior_xp.amount if prior_xp else 0,
                replayed=True,
            )

        if occurrence.status not in {MissionStatus.AVAILABLE, MissionStatus.IN_PROGRESS}:
            raise GameRuleViolation("Only available or in-progress missions can be completed.")

        incomplete_subtask_query = select(OccurrenceSubtask.id).where(
            OccurrenceSubtask.user_id == user_id,
            OccurrenceSubtask.occurrence_id == occurrence_id,
            OccurrenceSubtask.is_completed.is_(False),
        )
        if not occurrence_requires_subtasks(occurrence):
            incomplete_subtask_query = incomplete_subtask_query.where(
                OccurrenceSubtask.is_required.is_(True)
            )
        incomplete_subtask = db.scalar(incomplete_subtask_query.limit(1))
        if incomplete_subtask is not None:
            raise GameRuleViolation("All required subtasks must be completed first.")

        now = datetime.now(UTC)
        occurrence.status = MissionStatus.COMPLETED
        occurrence.completed_at = now
        if occurrence.started_at is None:
            occurrence.started_at = now

        event = GameEvent(
            user_id=user_id,
            event_type=GameEventType.MISSION_COMPLETED,
            aggregate_id=occurrence_id,
            schema_version=1,
            payload={"xp_awarded": occurrence.xp_award},
            idempotency_key=idempotency_key,
            occurred_at=now,
        )
        db.add(event)
        db.flush()

        if occurrence.xp_award > 0:
            db.add(
                XPTransaction(
                    user_id=user_id,
                    source_event_id=event.id,
                    amount=occurrence.xp_award,
                    transaction_kind="award",
                    idempotency_key=idempotency_key,
                )
            )

        result = CompletionResult(
            occurrence_id=occurrence_id,
            event_id=event.id,
            xp_awarded=occurrence.xp_award,
            replayed=False,
        )

    return result


def occurrence_requires_subtasks(occurrence: MissionOccurrence) -> bool:
    return occurrence.requires_all_subtasks_snapshot
