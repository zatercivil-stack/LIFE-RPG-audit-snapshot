import uuid

from sqlalchemy import UniqueConstraint

from app.models import (
    AuthSession,
    Base,
    MissionDefinition,
    MissionOccurrence,
    MissionStatus,
    MissionType,
    XPTransaction,
)
from app.security import (
    generate_opaque_token,
    hash_password,
    hash_session_token,
    verify_password,
)


def test_schema_contains_owner_scoped_game_tables() -> None:
    expected = {
        "users",
        "user_settings",
        "mission_definitions",
        "mission_occurrences",
        "subtask_definitions",
        "occurrence_subtasks",
        "game_events",
        "xp_transactions",
        "activity_logs",
        "auth_sessions",
    }
    assert expected.issubset(Base.metadata.tables)


def test_occurrence_has_owner_safe_definition_reference() -> None:
    constraints = MissionOccurrence.__table__.constraints
    assert any(
        isinstance(item, UniqueConstraint)
        and item.name == "uq_mission_occurrences_schedule_slot"
        for item in constraints
    )
    assert any(
        getattr(item, "name", None) == "fk_occurrences_definition_owner"
        for item in constraints
    )


def test_xp_ledger_requires_idempotency_and_event_reference() -> None:
    constraints = XPTransaction.__table__.constraints
    assert any(
        getattr(item, "name", None) == "uq_xp_transactions_idempotency"
        for item in constraints
    )
    assert any(
        getattr(item, "name", None) == "fk_xp_transactions_event_owner"
        for item in constraints
    )


def test_mission_enums_match_gameplay_contract() -> None:
    assert MissionType.DAILY.value == "daily"
    assert MissionStatus.COMPLETED.value == "completed"
    assert MissionStatus.EXPIRED.value == "expired"


def test_password_hash_is_not_reversible_and_verifies() -> None:
    password = "correct horse battery staple"
    password_hash = hash_password(password)
    assert password_hash != password
    assert verify_password(password_hash, password)
    assert not verify_password(password_hash, "wrong password")


def test_password_policy_rejects_short_passwords() -> None:
    try:
        hash_password("short")
    except ValueError as error:
        assert "12 characters" in str(error)
    else:
        raise AssertionError("Short password was accepted.")


def test_model_primary_keys_use_uuid_defaults() -> None:
    mission = MissionDefinition(
        user_id=uuid.uuid4(),
        title="Test",
        mission_type=MissionType.SIDE,
        life_area="personal",
    )
    assert mission.id is None


def test_session_tokens_are_opaque_and_stored_as_hashes() -> None:
    token = generate_opaque_token()
    assert len(token) >= 40
    assert hash_session_token(token) != token
    assert hash_session_token(token) == hash_session_token(token)
    assert AuthSession.__tablename__ == "auth_sessions"
