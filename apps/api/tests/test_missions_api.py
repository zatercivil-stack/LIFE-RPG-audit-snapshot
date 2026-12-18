import uuid
from datetime import UTC, date, datetime, time, timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.daily_missions import ensure_daily_occurrences, local_day_window
from app.db import get_db
from app.main import app
from app.models import (
    ActivityLog,
    Base,
    GameEvent,
    GameEventType,
    MissionDefinition,
    MissionOccurrence,
    MissionStatus,
    MissionType,
    SubtaskDefinition,
    User,
    XPTransaction,
)
from app.routers import auth as auth_router


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    testing_session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(engine)

    def override_db():
        db = testing_session()
        try:
            yield db
        finally:
            db.close()

    monkeypatch.setattr(
        auth_router,
        "get_settings",
        lambda: SimpleNamespace(
            bootstrap_token="test-bootstrap-secret",
            session_cookie_name="life_rpg_session",
            session_ttl_seconds=3600,
            cookie_secure=False,
        ),
    )
    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as test_client:
        test_client.post(
            "/api/v1/auth/bootstrap",
            headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
            json={
                "login": "owner",
                "password": "a-long-test-password-123",
                "display_name": "Owner",
                "timezone": "Europe/Amsterdam",
            },
        )
        yield test_client, testing_session
    app.dependency_overrides.clear()
    Base.metadata.drop_all(engine)
    engine.dispose()


def csrf(client: TestClient) -> dict[str, str]:
    return {"X-CSRF-Token": client.cookies.get("life_rpg_session_csrf", "")}


def test_mission_lifecycle_and_idempotent_xp(client) -> None:
    http, testing_session = client
    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Build the first mission",
            "mission_type": "side",
            "life_area": "career",
            "difficulty": "hard",
            "base_xp": 9999,
            "requires_all_subtasks": True,
            "subtasks": [
                {"title": "Plan the task", "required": True},
                {"title": "Finish the task", "required": False},
            ],
        },
    )
    assert created.status_code == 201, created.text
    mission = created.json()
    mission_id = mission["id"]
    required_subtask = mission["subtasks"][0]["id"]
    assert mission["xp_award"] == 25  # Client-supplied XP is ignored; Side Mission reward is server-owned.
    assert mission["difficulty"] == "hard"  # Difficulty is preserved from the creation request.

    blocked = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**csrf(http), "Idempotency-Key": "complete-1"},
    )
    assert blocked.status_code == 409

    started = http.post(f"/api/v1/missions/{mission_id}/start", headers=csrf(http))
    assert started.status_code == 200
    assert started.json()["status"] == "in_progress"

    checked = http.post(
        f"/api/v1/missions/{mission_id}/subtasks/{required_subtask}/complete",
        headers=csrf(http),
    )
    assert checked.status_code == 200
    assert checked.json()["subtasks"][0]["completed"] is True

    # "Requires all subtasks" means every child task must be complete,
    # including a child not individually marked required.
    still_blocked = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**csrf(http), "Idempotency-Key": "complete-1"},
    )
    assert still_blocked.status_code == 409

    optional_subtask = mission["subtasks"][1]["id"]
    checked_optional = http.post(
        f"/api/v1/missions/{mission_id}/subtasks/{optional_subtask}/complete",
        headers=csrf(http),
    )
    assert checked_optional.status_code == 200

    completed = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**csrf(http), "Idempotency-Key": "complete-1"},
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["status"] == "completed"
    assert completed.json()["completion"]["xp_awarded"] == 25
    assert completed.json()["completion"]["replayed"] is False

    replay = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**csrf(http), "Idempotency-Key": "complete-1"},
    )
    assert replay.status_code == 200
    assert replay.json()["completion"]["replayed"] is True

    with testing_session() as db:
        awards = db.scalars(select(XPTransaction)).all()
        assert len(awards) == 1
        assert awards[0].amount == 25

    overview = http.get("/api/v1/game/overview")
    assert overview.status_code == 200
    assert overview.json()["player"]["xp"] == 25
    assert overview.json()["player"]["level"] == 1
    assert overview.json()["completed_missions"] == 1



def test_game_analytics_uses_player_timezone_and_real_events(client) -> None:
    http, _ = client
    headers = csrf(http)
    created = http.post(
        "/api/v1/missions",
        headers=headers,
        json={"title": "Analytics mission", "mission_type": "side", "life_area": "career"},
    )
    assert created.status_code == 201, created.text
    mission_id = created.json()["id"]
    assert http.post(f"/api/v1/missions/{mission_id}/start", headers=headers).status_code == 200
    completed = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**headers, "Idempotency-Key": "analytics-complete-1"},
    )
    assert completed.status_code == 200, completed.text

    activity = http.post(
        "/api/v1/activities",
        headers=headers,
        json={"title": "Analytics walk", "life_area": "fitness", "duration_minutes": 42},
    )
    assert activity.status_code == 201, activity.text

    response = http.get("/api/v1/game/analytics?days=30")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["timezone"] == "Europe/Amsterdam"
    assert data["days"] == 30
    assert data["summary"]["completed_missions"] == 1
    assert data["summary"]["xp_awarded"] == 25
    assert data["summary"]["net_xp"] == 25
    assert data["summary"]["activities"] == 1
    assert data["summary"]["activity_minutes"] == 42
    assert data["by_area"] == [{"life_area": "career", "completed_missions": 1, "xp_awarded": 25}]
    assert len(data["daily"]) == 30
    assert sum(day["completed_missions"] for day in data["daily"]) == 1
    assert sum(day["activities"] for day in data["daily"]) == 1


def test_game_analytics_excludes_future_records(client) -> None:
    http, testing_session = client
    headers = csrf(http)
    created = http.post(
        "/api/v1/missions",
        headers=headers,
        json={"title": "Future analytics mission", "mission_type": "side", "life_area": "career"},
    )
    assert created.status_code == 201, created.text
    mission_id = uuid.UUID(created.json()["id"])
    completed = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**headers, "Idempotency-Key": "future-analytics-complete"},
    )
    assert completed.status_code == 200, completed.text

    activity = http.post(
        "/api/v1/activities",
        headers=headers,
        json={"title": "Future analytics activity", "life_area": "fitness", "duration_minutes": 60},
    )
    assert activity.status_code == 201, activity.text

    future = datetime.now(UTC) + timedelta(days=2)
    with testing_session() as db:
        occurrence = db.scalar(
            select(MissionOccurrence).where(MissionOccurrence.id == mission_id)
        )
        assert occurrence is not None
        occurrence.completed_at = future
        transactions = db.scalars(
            select(XPTransaction).where(XPTransaction.user_id == occurrence.user_id)
        ).all()
        assert transactions
        for transaction in transactions:
            transaction.created_at = future
        activity_row = db.scalar(
            select(ActivityLog).where(ActivityLog.id == uuid.UUID(activity.json()["id"]))
        )
        assert activity_row is not None
        activity_row.occurred_at = future
        db.commit()

    response = http.get("/api/v1/game/analytics?days=30")
    assert response.status_code == 200, response.text
    summary = response.json()["summary"]
    assert summary["completed_missions"] == 0
    assert summary["xp_awarded"] == 0
    assert summary["xp_corrections"] == 0
    assert summary["net_xp"] == 0
    assert summary["activities"] == 0
    assert summary["activity_minutes"] == 0
    assert response.json()["by_area"] == []
    assert response.json()["by_type"] == []
    assert sum(day["completed_missions"] for day in response.json()["daily"]) == 0
    assert sum(day["activities"] for day in response.json()["daily"]) == 0


def test_game_analytics_rejects_unsupported_period(client) -> None:
    http, _ = client
    assert http.get("/api/v1/game/analytics?days=365").status_code == 422


def test_missions_require_authentication_and_csrf(client) -> None:
    http, _ = client
    assert http.get("/api/v1/missions").status_code == 200
    assert http.post(
        "/api/v1/missions",
        json={"title": "No CSRF", "life_area": "personal"},
    ).status_code == 403


def test_activity_journal_does_not_award_xp(client) -> None:
    http, _ = client
    denied = http.post(
        "/api/v1/activities",
        json={"title": "Morning walk", "life_area": "health"},
    )
    assert denied.status_code == 403

    created = http.post(
        "/api/v1/activities",
        headers=csrf(http),
        json={
            "title": "Morning walk",
            "life_area": "health",
            "note": "Walked by the river.",
            "duration_minutes": 35,
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["title"] == "Morning walk"
    assert created.json()["duration_minutes"] == 35

    listing = http.get("/api/v1/activities")
    assert listing.status_code == 200
    assert len(listing.json()["items"]) == 1

    overview = http.get("/api/v1/game/overview")
    assert overview.json()["player"]["xp"] == 0


def test_daily_missions_recur_and_expire_at_player_local_midnight(client) -> None:
    http, testing_session = client
    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Daily reading",
            "mission_type": "daily",
            "life_area": "education",
            "requires_all_subtasks": True,
            "subtasks": [
                {"title": "Read ten pages", "required": True},
                {"title": "Write a short note", "required": False},
            ],
        },
    )
    assert created.status_code == 201, created.text
    first = created.json()
    assert first["type"] == "daily"
    assert first["xp_award"] == 10
    assert first["timezone"] == "Europe/Amsterdam"
    assert first["local_date"] is not None
    assert first["due_at"] is not None
    assert len(first["subtasks"]) == 2

    # Repeated syncs on the same local day must return one stable occurrence.
    listed = http.get("/api/v1/missions")
    assert listed.status_code == 200
    todays = [item for item in listed.json()["items"] if item["type"] == "daily"]
    assert len(todays) == 1
    assert todays[0]["id"] == first["id"]

    local_date = date.fromisoformat(first["local_date"])
    next_midnight = datetime.combine(
        local_date + timedelta(days=3),
        time.min,
        tzinfo=ZoneInfo("Europe/Amsterdam"),
    ).astimezone(UTC)
    with testing_session() as db:
        owner = db.scalar(select(User).where(User.normalized_login == "owner"))
        assert owner is not None
        ensure_daily_occurrences(db, user_id=owner.id, now=next_midnight)
        db.commit()
        occurrences = db.scalars(
            select(MissionOccurrence)
            .where(
                MissionOccurrence.user_id == owner.id,
                MissionOccurrence.mission_type_snapshot == MissionType.DAILY,
            )
            .order_by(MissionOccurrence.local_date.asc())
        ).all()
        assert len(occurrences) == 4
        assert [item.local_date for item in occurrences] == [
            local_date,
            local_date + timedelta(days=1),
            local_date + timedelta(days=2),
            local_date + timedelta(days=3),
        ]
        assert all(item.status == MissionStatus.EXPIRED for item in occurrences[:3])
        expired_due_at = occurrences[0].due_at
        if expired_due_at.tzinfo is None:  # SQLite test adapter drops timezone metadata.
            expired_due_at = expired_due_at.replace(tzinfo=UTC)
        assert expired_due_at < next_midnight
        assert occurrences[3].status == MissionStatus.AVAILABLE
        assert occurrences[3].subtasks[0].is_completed is False

        # A retry at the same instant cannot generate a duplicate schedule slot.
        ensure_daily_occurrences(db, user_id=owner.id, now=next_midnight)
        db.commit()
        count = db.scalar(
            select(MissionOccurrence.id).where(
                MissionOccurrence.user_id == owner.id,
                MissionOccurrence.mission_type_snapshot == MissionType.DAILY,
                MissionOccurrence.local_date == local_date + timedelta(days=3),
            )
        )
        assert count is not None
        assert len(
            db.scalars(
                select(MissionOccurrence).where(
                    MissionOccurrence.user_id == owner.id,
                    MissionOccurrence.mission_type_snapshot == MissionType.DAILY,
                    MissionOccurrence.local_date == local_date + timedelta(days=3),
                )
            ).all()
        ) == 1


def test_local_day_window_respects_daylight_saving_time() -> None:
    spring_start, spring_end = local_day_window("Europe/Amsterdam", date(2027, 3, 28))
    autumn_start, autumn_end = local_day_window("Europe/Amsterdam", date(2027, 10, 31))

    assert spring_end - spring_start == timedelta(hours=23)
    assert autumn_end - autumn_start == timedelta(hours=25)


def test_bootstrap_rejects_unknown_iana_timezone(client) -> None:
    http, _ = client
    response = http.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json={
            "login": "invalid-zone",
            "password": "a-long-test-password-123",
            "display_name": "Invalid",
            "timezone": "Mars/Olympus",
        },
    )
    # The fixture already created the owner; invalid timezone validation still
    # runs before the one-time bootstrap conflict check.
    assert response.status_code == 422


def test_xp_corrections_are_immutable_auditable_and_idempotent(client) -> None:
    http, testing_session = client
    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Complete a side mission",
            "mission_type": "side",
            "life_area": "career",
        },
    )
    assert created.status_code == 201, created.text
    mission_id = created.json()["id"]

    completed = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**csrf(http), "Idempotency-Key": "award-for-correction-test"},
    )
    assert completed.status_code == 200, completed.text

    ledger = http.get("/api/v1/game/xp-transactions")
    assert ledger.status_code == 200
    assert len(ledger.json()["items"]) == 1
    original = ledger.json()["items"][0]
    assert original["amount"] == 25
    assert original["kind"] == "award"
    original_id = original["id"]

    denied = http.post(
        f"/api/v1/game/xp-transactions/{original_id}/corrections",
        json={"amount": 10, "reason": "Incorrect award"},
    )
    assert denied.status_code == 403

    headers = {**csrf(http), "Idempotency-Key": "correction-001"}
    corrected = http.post(
        f"/api/v1/game/xp-transactions/{original_id}/corrections",
        headers=headers,
        json={"amount": 10, "reason": "Award was overstated"},
    )
    assert corrected.status_code == 200, corrected.text
    assert corrected.json()["amount"] == -10
    assert corrected.json()["kind"] == "correction"
    assert corrected.json()["correction_of_id"] == original_id
    assert corrected.json()["remaining_award"] == 15
    assert corrected.json()["replayed"] is False

    replay = http.post(
        f"/api/v1/game/xp-transactions/{original_id}/corrections",
        headers=headers,
        json={"amount": 10, "reason": "Award was overstated"},
    )
    assert replay.status_code == 200
    assert replay.json()["replayed"] is True
    assert replay.json()["id"] == corrected.json()["id"]

    too_much = http.post(
        f"/api/v1/game/xp-transactions/{original_id}/corrections",
        headers={**csrf(http), "Idempotency-Key": "correction-too-much"},
        json={"amount": 16, "reason": "Attempt to overcorrect"},
    )
    assert too_much.status_code == 409

    remainder = http.post(
        f"/api/v1/game/xp-transactions/{original_id}/corrections",
        headers={**csrf(http), "Idempotency-Key": "correction-remainder"},
        json={"amount": 15, "reason": "Remove the remaining incorrect award"},
    )
    assert remainder.status_code == 200
    assert remainder.json()["amount"] == -15
    assert remainder.json()["remaining_award"] == 0

    final_ledger = http.get("/api/v1/game/xp-transactions")
    final_award = next(item for item in final_ledger.json()["items"] if item["id"] == original_id)
    assert final_award["remaining_award"] == 0

    with testing_session() as db:
        transactions = db.scalars(
            select(XPTransaction).order_by(XPTransaction.created_at.asc())
        ).all()
        assert len(transactions) == 3
        assert transactions[0].id.hex == original_id.replace("-", "")
        assert transactions[0].amount == 25
        assert transactions[0].transaction_kind == "award"
        assert [item.amount for item in transactions[1:]] == [-10, -15]
        assert all(item.correction_of_id == transactions[0].id for item in transactions[1:])

    overview = http.get("/api/v1/game/overview")
    assert overview.status_code == 200
    assert overview.json()["player"]["xp"] == 0


def test_mission_definition_edit_updates_active_snapshot_and_future_subtask_template(client) -> None:
    http, testing_session = client
    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Old mission title",
            "mission_type": "side",
            "life_area": "career",
            "subtasks": [{"title": "Old subtask", "required": False}],
        },
    )
    assert created.status_code == 201, created.text
    mission = created.json()

    updated = http.patch(
        f"/api/v1/missions/definitions/{mission['definition_id']}",
        headers=csrf(http),
        json={
            "title": "Updated mission title",
            "description": "Updated description",
            "life_area": "business",
            "difficulty": "hard",
            "requires_all_subtasks": True,
            "subtasks": [{"title": "New template subtask", "required": True}],
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["definition_version"] == 2
    assert updated.json()["updated_occurrences"] == 1

    listing = http.get("/api/v1/missions")
    active = next(item for item in listing.json()["items"] if item["id"] == mission["id"])
    assert active["title"] == "Updated mission title"
    assert active["description"] == "Updated description"
    assert active["life_area"] == "business"
    assert active["difficulty"] == "hard"
    assert active["definition_version"] == 2
    # Existing occurrence subtask snapshots are intentionally not rewritten.
    assert [item["title"] for item in active["subtasks"]] == ["Old subtask"]

    # The edited definition now requires all subtasks, but this existing
    # occurrence keeps its original false snapshot and remains completable.
    completed = http.post(
        f"/api/v1/missions/{mission['id']}/complete",
        headers={**csrf(http), "Idempotency-Key": "complete-using-original-policy"},
    )
    assert completed.status_code == 200, completed.text

    with testing_session() as db:
        definition = db.scalar(
            select(MissionDefinition).where(
                MissionDefinition.id == uuid.UUID(mission["definition_id"])
            )
        )
        assert definition is not None
        templates = db.scalars(
            select(SubtaskDefinition).where(
                SubtaskDefinition.mission_definition_id == definition.id
            )
        ).all()
        assert [(item.title, item.is_required) for item in templates] == [
            ("New template subtask", True)
        ]
        event = db.scalar(
            select(GameEvent).where(
                GameEvent.aggregate_id == definition.id,
                GameEvent.event_type == GameEventType.MISSION_DEFINITION_UPDATED,
            )
        )
        assert event is not None


def test_completed_mission_snapshot_is_immutable_after_definition_edit(client) -> None:
    http, _ = client
    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Completed title",
            "mission_type": "side",
            "life_area": "personal",
        },
    )
    assert created.status_code == 201
    mission = created.json()

    completed = http.post(
        f"/api/v1/missions/{mission['id']}/complete",
        headers={**csrf(http), "Idempotency-Key": "complete-before-definition-edit"},
    )
    assert completed.status_code == 200

    updated = http.patch(
        f"/api/v1/missions/definitions/{mission['definition_id']}",
        headers=csrf(http),
        json={"title": "New definition title"},
    )
    assert updated.status_code == 200
    assert updated.json()["updated_occurrences"] == 0

    listing = http.get("/api/v1/missions")
    historical = next(item for item in listing.json()["items"] if item["id"] == mission["id"])
    assert historical["status"] == "completed"
    assert historical["title"] == "Completed title"


def test_archived_daily_definition_stops_future_occurrences(client) -> None:
    http, testing_session = client
    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Archived daily mission",
            "mission_type": "daily",
            "life_area": "health",
        },
    )
    assert created.status_code == 201, created.text
    mission = created.json()
    local_date = date.fromisoformat(mission["local_date"])

    edited = http.patch(
        f"/api/v1/missions/definitions/{mission['definition_id']}",
        headers=csrf(http),
        json={"title": "New daily definition title"},
    )
    assert edited.status_code == 200
    assert edited.json()["updated_occurrences"] == 0
    assert edited.json()["definition_version"] == 2

    archived = http.post(
        f"/api/v1/missions/definitions/{mission['definition_id']}/archive",
        headers=csrf(http),
    )
    assert archived.status_code == 200
    assert archived.json()["is_archived"] is True
    assert archived.json()["definition_version"] == 3

    replay = http.post(
        f"/api/v1/missions/definitions/{mission['definition_id']}/archive",
        headers=csrf(http),
    )
    assert replay.status_code == 200
    assert replay.json()["definition_version"] == 3

    rejected_edit = http.patch(
        f"/api/v1/missions/definitions/{mission['definition_id']}",
        headers=csrf(http),
        json={"title": "Should not edit archived definition"},
    )
    assert rejected_edit.status_code == 409

    next_day_start, _ = local_day_window(
        "Europe/Amsterdam",
        local_date + timedelta(days=1),
    )
    with testing_session() as db:
        owner = db.scalar(select(User).where(User.normalized_login == "owner"))
        assert owner is not None
        ensure_daily_occurrences(db, user_id=owner.id, now=next_day_start)
        db.commit()
        occurrences = db.scalars(
            select(MissionOccurrence).where(
                MissionOccurrence.definition_id == uuid.UUID(mission["definition_id"])
            )
        ).all()
        assert len(occurrences) == 1
        assert occurrences[0].status == MissionStatus.EXPIRED
        assert occurrences[0].title_snapshot == "Archived daily mission"
        assert occurrences[0].definition_version_snapshot == 1
        definition = db.get(MissionDefinition, occurrences[0].definition_id)
        assert definition is not None and definition.is_archived

        archive_event = db.scalar(
            select(GameEvent).where(
                GameEvent.aggregate_id == definition.id,
                GameEvent.event_type == GameEventType.MISSION_DEFINITION_ARCHIVED,
            )
        )
        assert archive_event is not None


def test_activity_edit_soft_delete_restore_and_audit_history(client) -> None:
    http, testing_session = client
    created = http.post(
        "/api/v1/activities",
        headers=csrf(http),
        json={
            "title": "Morning walk",
            "life_area": "health",
            "note": "Initial note",
            "duration_minutes": 20,
        },
    )
    assert created.status_code == 201, created.text
    activity_id = created.json()["id"]
    assert created.json()["version"] == 1

    edited = http.patch(
        f"/api/v1/activities/{activity_id}",
        headers=csrf(http),
        json={
            "title": "Evening walk",
            "life_area": "fitness",
            "note": "Updated note",
            "duration_minutes": 45,
        },
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["title"] == "Evening walk"
    assert edited.json()["life_area"] == "fitness"
    assert edited.json()["duration_minutes"] == 45
    assert edited.json()["version"] == 2

    denied_edit = http.patch(
        f"/api/v1/activities/{activity_id}",
        json={"title": "Missing CSRF"},
    )
    assert denied_edit.status_code == 403

    deleted = http.delete(
        f"/api/v1/activities/{activity_id}",
        headers=csrf(http),
    )
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    assert deleted.json()["already_deleted"] is False
    assert http.get("/api/v1/activities").json()["items"] == []
    deleted_listing = http.get("/api/v1/activities/deleted")
    assert len(deleted_listing.json()["items"]) == 1

    delete_replay = http.delete(
        f"/api/v1/activities/{activity_id}",
        headers=csrf(http),
    )
    assert delete_replay.status_code == 200
    assert delete_replay.json()["already_deleted"] is True

    blocked_edit = http.patch(
        f"/api/v1/activities/{activity_id}",
        headers=csrf(http),
        json={"title": "Cannot edit deleted activity"},
    )
    assert blocked_edit.status_code == 409

    restored = http.post(
        f"/api/v1/activities/{activity_id}/restore",
        headers=csrf(http),
    )
    assert restored.status_code == 200
    assert restored.json()["title"] == "Evening walk"
    assert restored.json()["version"] == 4
    assert len(http.get("/api/v1/activities").json()["items"]) == 1

    with testing_session() as db:
        item = db.get(ActivityLog, uuid.UUID(activity_id))
        assert item is not None
        assert item.deleted_at is None
        assert item.version == 4
        events = db.scalars(
            select(GameEvent)
            .where(GameEvent.aggregate_id == item.id)
            .order_by(GameEvent.occurred_at.asc())
        ).all()
        assert [event.event_type for event in events] == [
            GameEventType.ACTIVITY_CREATED,
            GameEventType.ACTIVITY_UPDATED,
            GameEventType.ACTIVITY_DELETED,
            GameEventType.ACTIVITY_RESTORED,
        ]
        assert events[1].payload["before"]["title"] == "Morning walk"
        assert events[1].payload["after"]["title"] == "Evening walk"
        assert events[2].payload["before"]["note"] == "Updated note"
        assert db.scalar(select(XPTransaction.id)) is None

    overview = http.get("/api/v1/game/overview")
    assert overview.json()["player"]["xp"] == 0


def test_mission_coordinates_are_validated_and_exposed_as_geojson(client) -> None:
    http, _ = client
    incomplete = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Incomplete location",
            "mission_type": "side",
            "life_area": "personal",
            "location_latitude": 25.7617,
        },
    )
    assert incomplete.status_code == 422

    created = http.post(
        "/api/v1/missions",
        headers=csrf(http),
        json={
            "title": "Visit the waterfront",
            "mission_type": "side",
            "life_area": "personal",
            "location_latitude": 25.7617,
            "location_longitude": -80.1918,
        },
    )
    assert created.status_code == 201, created.text
    mission = created.json()
    assert mission["location_latitude"] == pytest.approx(25.7617)
    assert mission["location_longitude"] == pytest.approx(-80.1918)

    features = http.get("/api/v1/map/features")
    assert features.status_code == 200
    payload = features.json()
    assert payload["type"] == "FeatureCollection"
    assert len(payload["features"]) == 1
    feature = payload["features"][0]
    assert feature["id"] == mission["id"]
    assert feature["geometry"]["type"] == "Point"
    assert feature["geometry"]["coordinates"] == pytest.approx([-80.1918, 25.7617])
    assert feature["properties"]["title"] == "Visit the waterfront"
    assert feature["properties"]["description"] is None
    assert feature["properties"]["difficulty"] == "normal"
    assert feature["properties"]["xp_award"] == 25
    assert "due_at" in feature["properties"]

    updated = http.patch(
        f"/api/v1/missions/definitions/{mission['definition_id']}",
        headers=csrf(http),
        json={"location_latitude": 25.7907, "location_longitude": -80.13},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["location_latitude"] == pytest.approx(25.7907)

    refreshed = http.get("/api/v1/map/features").json()["features"]
    assert refreshed[0]["geometry"]["coordinates"] == pytest.approx([-80.13, 25.7907])


def test_map_features_support_viewport_bounds_and_bounded_results(client) -> None:
    http, _ = client
    headers = csrf(http)
    locations = [
        ("Downtown", 25.7617, -80.1918),
        ("North", 25.7907, -80.1300),
        ("Outside", 26.1000, -80.2000),
    ]
    for title, latitude, longitude in locations:
        response = http.post(
            "/api/v1/missions",
            headers=headers,
            json={
                "title": title,
                "description": "hidden description phrase" if title == "Outside" else None,
                "mission_type": "side",
                "life_area": "personal",
                "location_latitude": latitude,
                "location_longitude": longitude,
            },
        )
        assert response.status_code == 201, response.text

    viewport = http.get(
        "/api/v1/map/features",
        params={"west": -80.25, "south": 25.70, "east": -80.10, "north": 25.85},
    )
    assert viewport.status_code == 200
    payload = viewport.json()
    assert {feature["properties"]["title"] for feature in payload["features"]} == {
        "Downtown",
        "North",
    }
    assert payload["meta"] == {"limit": 500, "offset": 0, "has_more": False}

    incomplete_bounds = http.get(
        "/api/v1/map/features",
        params={"west": -81, "south": 24},
    )
    assert incomplete_bounds.status_code == 422

    invalid_bounds = http.get(
        "/api/v1/map/features",
        params={"west": -80, "south": 26, "east": -79, "north": 25},
    )
    assert invalid_bounds.status_code == 422

    limited = http.get("/api/v1/map/features", params={"limit": 2})
    assert limited.status_code == 200
    assert len(limited.json()["features"]) == 2
    assert limited.json()["meta"] == {"limit": 2, "offset": 0, "has_more": True}

    next_page = http.get("/api/v1/map/features", params={"limit": 2, "offset": 2})
    assert next_page.status_code == 200
    assert len(next_page.json()["features"]) == 1
    assert next_page.json()["meta"] == {"limit": 2, "offset": 2, "has_more": False}
    assert {item["id"] for item in limited.json()["features"]}.isdisjoint(
        {item["id"] for item in next_page.json()["features"]}
    )

    # Search is global: a matching location outside the current viewport is returned.
    searched = http.get(
        "/api/v1/map/features",
        params={
            "west": -80.25,
            "south": 25.70,
            "east": -80.10,
            "north": 25.85,
            "q": "Outside",
        },
    )
    assert searched.status_code == 200
    assert [feature["properties"]["title"] for feature in searched.json()["features"]] == [
        "Outside"
    ]

    searched_by_description = http.get(
        "/api/v1/map/features",
        params={"q": "hidden description phrase"},
    )
    assert searched_by_description.status_code == 200
    assert [feature["properties"]["title"] for feature in searched_by_description.json()["features"]] == [
        "Outside"
    ]


def test_map_features_support_antimeridian_crossing_bounds(client) -> None:
    http, _ = client
    headers = csrf(http)
    for title, longitude in [("West edge", 179.5), ("East edge", -179.5), ("Middle", 0.0)]:
        response = http.post(
            "/api/v1/missions",
            headers=headers,
            json={
                "title": title,
                "mission_type": "side",
                "life_area": "personal",
                "location_latitude": 10.0,
                "location_longitude": longitude,
            },
        )
        assert response.status_code == 201, response.text

    response = http.get(
        "/api/v1/map/features",
        params={"west": 170, "south": 0, "east": -170, "north": 20},
    )
    assert response.status_code == 200
    assert {feature["properties"]["title"] for feature in response.json()["features"]} == {
        "West edge",
        "East edge",
    }


def test_achievement_unlocks_are_persistent_and_idempotent(client) -> None:
    http, testing_session = client
    headers = csrf(http)
    created = http.post("/api/v1/missions", headers=headers, json={"title":"First achievement","mission_type":"side","life_area":"career"})
    assert created.status_code == 201, created.text
    mission_id = created.json()["id"]
    assert http.post(f"/api/v1/missions/{mission_id}/start", headers=headers).status_code == 200
    key_headers = {**headers, "Idempotency-Key":"achievement-first"}
    assert http.post(f"/api/v1/missions/{mission_id}/complete", headers=key_headers).status_code == 200
    data = http.get("/api/v1/game/achievements").json()
    by_key = {item["key"]: item for item in data["items"]}
    assert data["unlocked_count"] == 1
    assert by_key["first_mission"]["unlocked"] is True
    assert by_key["xp_100"]["unlocked"] is False
    assert http.post(f"/api/v1/missions/{mission_id}/complete", headers=key_headers).status_code == 200
    assert http.get("/api/v1/game/achievements").json()["unlocked_count"] == 1
    from app.models import AchievementUnlock
    with testing_session() as db:
        assert db.query(AchievementUnlock).count() == 1


def test_achievement_milestones_unlock_once_across_multiple_missions(client) -> None:
    http, testing_session = client
    headers = csrf(http)
    areas = ["career", "business", "health", "fitness", "education"]

    for index, area in enumerate(areas):
        created = http.post(
            "/api/v1/missions",
            headers=headers,
            json={"title": f"Milestone mission {index + 1}", "mission_type": "side", "life_area": area},
        )
        assert created.status_code == 201, created.text
        mission_id = created.json()["id"]
        started = http.post(f"/api/v1/missions/{mission_id}/start", headers=headers)
        assert started.status_code == 200, started.text
        completed = http.post(
            f"/api/v1/missions/{mission_id}/complete",
            headers={**headers, "Idempotency-Key": f"milestone-{index + 1}"},
        )
        assert completed.status_code == 200, completed.text

    response = http.get("/api/v1/game/achievements")
    assert response.status_code == 200, response.text
    data = response.json()
    by_key = {item["key"]: item for item in data["items"]}
    assert data["unlocked_count"] == 5
    for key in ["first_mission", "missions_5", "xp_100", "areas_3", "areas_5"]:
        assert by_key[key]["unlocked"] is True
    assert by_key["missions_5"]["progress"] == 5
    assert by_key["xp_100"]["progress"] == 100
    assert by_key["areas_5"]["progress"] == 5

    # Repeated reads must not create duplicate unlock rows.
    assert http.get("/api/v1/game/achievements").json()["unlocked_count"] == 5
    from app.models import AchievementUnlock
    with testing_session() as db:
        assert db.query(AchievementUnlock).count() == 5


def test_activity_unlocks_journal_achievement_without_xp(client) -> None:
    http, testing_session = client
    created = http.post("/api/v1/activities", headers=csrf(http), json={"title":"Journal entry","life_area":"health","duration_minutes":15})
    assert created.status_code == 201, created.text
    items = {item["key"]:item for item in http.get("/api/v1/game/achievements").json()["items"]}
    assert items["first_activity"]["unlocked"] is True
    assert items["activities_10"]["progress"] == 1
    assert http.get("/api/v1/game/overview").json()["player"]["xp"] == 0
    from app.models import AchievementUnlock
    with testing_session() as db:
        assert db.query(AchievementUnlock).count() == 1


def test_mission_listing_supports_stable_pagination(client) -> None:
    http, _ = client
    headers = csrf(http)
    for index in range(5):
        response = http.post("/api/v1/missions", headers=headers, json={"title": f"Page mission {index}", "mission_type": "side", "life_area": "personal"})
        assert response.status_code == 201, response.text
    pages = [http.get("/api/v1/missions", params={"limit": 2, "offset": offset}) for offset in (0, 2, 4)]
    assert all(page.status_code == 200 for page in pages)
    assert [len(page.json()["items"]) for page in pages] == [2, 2, 1]
    assert pages[0].json()["total_count"] == 5
    assert pages[0].json()["has_more"] is True
    assert pages[-1].json()["has_more"] is False
    ids = [item["id"] for page in pages for item in page.json()["items"]]
    assert len(ids) == len(set(ids)) == 5
    assert http.get("/api/v1/missions", params={"limit": 201}).status_code == 422


def test_activity_and_xp_history_support_pagination(client) -> None:
    http, _ = client
    headers = csrf(http)
    for index in range(3):
        created = http.post("/api/v1/activities", headers=headers, json={"title": f"Journal page {index}", "life_area": "personal"})
        assert created.status_code == 201, created.text
    activity_page = http.get("/api/v1/activities", params={"limit": 2})
    assert activity_page.status_code == 200
    assert len(activity_page.json()["items"]) == 2
    assert activity_page.json()["total_count"] == 3
    assert activity_page.json()["has_more"] is True
    assert http.get("/api/v1/activities", params={"limit": 2, "offset": 2}).json()["has_more"] is False

    deleted_id = activity_page.json()["items"][0]["id"]
    assert http.delete(f"/api/v1/activities/{deleted_id}", headers=headers).status_code == 200
    deleted_page = http.get("/api/v1/activities/deleted", params={"limit": 1})
    assert deleted_page.json()["total_count"] == 1
    assert deleted_page.json()["has_more"] is False

    for index in range(3):
        mission = http.post("/api/v1/missions", headers=headers, json={"title": f"XP page {index}", "mission_type": "side", "life_area": "personal"}).json()
        mission_id = mission["id"]
        assert http.post(f"/api/v1/missions/{mission_id}/start", headers=headers).status_code == 200
        completed = http.post(f"/api/v1/missions/{mission_id}/complete", headers={**headers, "Idempotency-Key": f"xp-page-{index}"})
        assert completed.status_code == 200, completed.text
    xp_page = http.get("/api/v1/game/xp-transactions", params={"limit": 2})
    assert xp_page.status_code == 200
    assert len(xp_page.json()["items"]) == 2
    assert xp_page.json()["total_count"] == 3
    assert xp_page.json()["has_more"] is True


def test_game_event_history_is_paginated_and_owner_scoped(client) -> None:
    http, _ = client
    headers = csrf(http)
    created = http.post(
        "/api/v1/activities",
        headers=headers,
        json={"title": "History entry", "life_area": "personal", "note": "Original"},
    )
    assert created.status_code == 201, created.text
    activity_id = created.json()["id"]
    updated = http.patch(
        f"/api/v1/activities/{activity_id}",
        headers=headers,
        json={"title": "Updated history entry"},
    )
    assert updated.status_code == 200, updated.text

    first_page = http.get("/api/v1/game/events", params={"limit": 1})
    assert first_page.status_code == 200, first_page.text
    page = first_page.json()
    assert page["limit"] == 1
    assert page["offset"] == 0
    assert len(page["items"]) == 1
    assert page["total_count"] == 2
    assert page["has_more"] is True
    assert page["items"][0]["type"] == GameEventType.ACTIVITY_UPDATED.value
    assert page["items"][0]["aggregate_id"] == activity_id
    assert page["items"][0]["payload"]["before"]["title"] == "History entry"
    assert page["items"][0]["payload"]["after"]["title"] == "Updated history entry"

    second_page = http.get("/api/v1/game/events", params={"limit": 1, "offset": 1})
    assert second_page.status_code == 200, second_page.text
    assert second_page.json()["items"][0]["type"] == GameEventType.ACTIVITY_CREATED.value
    assert second_page.json()["has_more"] is False


def test_xp_achievement_progress_uses_net_balance_after_correction(client) -> None:
    http, _ = client
    headers = csrf(http)
    created = http.post(
        "/api/v1/missions",
        headers=headers,
        json={"title": "Earn first hundred", "mission_type": "main", "life_area": "career"},
    )
    assert created.status_code == 201, created.text
    mission_id = created.json()["id"]
    assert http.post(f"/api/v1/missions/{mission_id}/start", headers=headers).status_code == 200
    completed = http.post(
        f"/api/v1/missions/{mission_id}/complete",
        headers={**headers, "Idempotency-Key": "achievement-xp-100"},
    )
    assert completed.status_code == 200, completed.text

    before = http.get("/api/v1/game/achievements")
    xp_achievement = next(item for item in before.json()["items"] if item["key"] == "xp_100")
    assert xp_achievement["progress"] == 100
    assert xp_achievement["unlocked"] is True

    award = http.get("/api/v1/game/xp-transactions").json()["items"][0]
    corrected = http.post(
        f"/api/v1/game/xp-transactions/{award['id']}/corrections",
        headers={**headers, "Idempotency-Key": "achievement-xp-correction"},
        json={"amount": 1, "reason": "Correct a one point over-award"},
    )
    assert corrected.status_code == 200, corrected.text

    after = http.get("/api/v1/game/achievements")
    xp_achievement = next(item for item in after.json()["items"] if item["key"] == "xp_100")
    assert xp_achievement["progress"] == 99
    # Unlocks are permanent, while live progress reflects the corrected balance.
    assert xp_achievement["unlocked"] is True
