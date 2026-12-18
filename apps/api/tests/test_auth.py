from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import get_db
from app.main import app
from app.models import Base
from app.routers import auth as auth_router


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(engine)

    def override_db():
        db = TestingSession()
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
        yield test_client
    app.dependency_overrides.clear()
    Base.metadata.drop_all(engine)
    engine.dispose()


def test_owner_bootstrap_login_me_and_logout(client: TestClient) -> None:
    bootstrap = client.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json={
            "login": "Owner",
            "password": "a-long-test-password-123",
            "display_name": "Owner",
            "timezone": "Europe/Amsterdam",
        },
    )
    assert bootstrap.status_code == 201
    assert bootstrap.json()["login"] == "owner"
    assert "life_rpg_session" in client.cookies
    csrf = client.cookies.get("life_rpg_session_csrf")
    assert csrf

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["timezone"] == "Europe/Amsterdam"

    rejected_logout = client.post("/api/v1/auth/logout")
    assert rejected_logout.status_code == 403

    logout = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})
    assert logout.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401


def test_bootstrap_is_one_time_and_login_is_case_insensitive(client: TestClient) -> None:
    payload = {
        "login": "Owner",
        "password": "a-long-test-password-123",
        "display_name": "Owner",
        "timezone": "UTC",
    }
    first = client.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json=payload,
    )
    assert first.status_code == 201

    second = client.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json=payload,
    )
    assert second.status_code == 409

    client.post("/api/v1/auth/logout", headers={
        "X-CSRF-Token": client.cookies.get("life_rpg_session_csrf", "")
    })
    login = client.post(
        "/api/v1/auth/login",
        json={"login": "OWNER", "password": "a-long-test-password-123"},
    )
    assert login.status_code == 200


def test_bootstrap_requires_secret(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "login": "Owner",
            "password": "a-long-test-password-123",
        },
    )
    assert response.status_code == 404



def test_profile_can_be_updated_and_requires_csrf(client: TestClient) -> None:
    bootstrap = client.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json={
            "login": "Owner",
            "password": "a-long-test-password-123",
            "display_name": "Owner",
            "timezone": "UTC",
        },
    )
    assert bootstrap.status_code == 201
    rejected = client.patch(
        "/api/v1/auth/me",
        json={"display_name": "New Name", "timezone": "Europe/Amsterdam"},
    )
    assert rejected.status_code == 403
    csrf = client.cookies.get("life_rpg_session_csrf")
    updated = client.patch(
        "/api/v1/auth/me",
        headers={"X-CSRF-Token": csrf},
        json={"display_name": "  New Name  ", "timezone": "Europe/Amsterdam", "locale": "en-US"},
    )
    assert updated.status_code == 200
    assert updated.json()["display_name"] == "New Name"
    assert updated.json()["timezone"] == "Europe/Amsterdam"
    assert updated.json()["locale"] == "en-US"
    current = client.get("/api/v1/auth/me").json()
    assert current["display_name"] == "New Name"
    assert current["locale"] == "en-US"


def test_profile_rejects_invalid_timezone_and_empty_display_name(client: TestClient) -> None:
    client.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json={
            "login": "Owner",
            "password": "a-long-test-password-123",
            "display_name": "Owner",
            "timezone": "UTC",
        },
    )
    csrf = client.cookies.get("life_rpg_session_csrf")
    headers = {"X-CSRF-Token": csrf}
    assert client.patch(
        "/api/v1/auth/me",
        headers=headers,
        json={"display_name": "Player", "timezone": "Not/A-Timezone"},
    ).status_code == 422
    assert client.patch(
        "/api/v1/auth/me",
        headers=headers,
        json={"display_name": "   ", "timezone": "UTC"},
    ).status_code == 422


def test_profile_rejects_unsupported_locale(client: TestClient) -> None:
    client.post(
        "/api/v1/auth/bootstrap",
        headers={"X-Bootstrap-Token": "test-bootstrap-secret"},
        json={"login": "Owner", "password": "a-long-test-password-123", "display_name": "Owner", "timezone": "UTC"},
    )
    csrf = client.cookies.get("life_rpg_session_csrf")
    response = client.patch(
        "/api/v1/auth/me",
        headers={"X-CSRF-Token": csrf},
        json={"display_name": "Player", "timezone": "UTC", "locale": "fr-FR"},
    )
    assert response.status_code == 422
