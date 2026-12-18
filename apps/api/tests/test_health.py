from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "life-rpg-api",
        "version": "0.2.0",
    }


def test_game_overview_requires_authentication() -> None:
    response = client.get("/api/v1/game/overview")

    assert response.status_code == 401
