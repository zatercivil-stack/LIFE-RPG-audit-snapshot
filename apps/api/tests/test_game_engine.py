import uuid

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.game_engine import GameRuleViolation, complete_occurrence
from app.models import (
    Base,
    Difficulty,
    MissionDefinition,
    MissionOccurrence,
    MissionStatus,
    MissionType,
    User,
    XPTransaction,
)


def create_game_session() -> tuple[Session, uuid.UUID, uuid.UUID]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = Session(engine)
    user = User(normalized_login="owner", password_hash="not-used")
    session.add(user)
    session.flush()
    definition = MissionDefinition(
        user_id=user.id,
        title="Finish a task",
        mission_type=MissionType.SIDE,
        life_area="personal",
        difficulty=Difficulty.NORMAL,
        base_xp=30,
    )
    session.add(definition)
    session.flush()
    occurrence = MissionOccurrence(
        user_id=user.id,
        definition_id=definition.id,
        occurrence_key="once",
        title_snapshot=definition.title,
        mission_type_snapshot=definition.mission_type,
        life_area_snapshot=definition.life_area,
        difficulty_snapshot=definition.difficulty,
        xp_award=30,
        status=MissionStatus.AVAILABLE,
    )
    session.add(occurrence)
    session.commit()
    return session, user.id, occurrence.id


def test_completion_awards_xp_once_and_replays_same_key() -> None:
    session, user_id, occurrence_id = create_game_session()
    first = complete_occurrence(
        session,
        user_id=user_id,
        occurrence_id=occurrence_id,
        idempotency_key="complete-1",
    )
    replay = complete_occurrence(
        session,
        user_id=user_id,
        occurrence_id=occurrence_id,
        idempotency_key="complete-1",
    )

    assert first.xp_awarded == 30
    assert first.replayed is False
    assert replay.replayed is True
    assert replay.event_id == first.event_id
    assert session.query(XPTransaction).count() == 1
    session.close()


def test_completed_mission_rejects_a_different_idempotency_key() -> None:
    session, user_id, occurrence_id = create_game_session()
    complete_occurrence(
        session,
        user_id=user_id,
        occurrence_id=occurrence_id,
        idempotency_key="complete-1",
    )

    with pytest.raises(GameRuleViolation):
        complete_occurrence(
            session,
            user_id=user_id,
            occurrence_id=occurrence_id,
            idempotency_key="complete-2",
        )
    session.close()
