from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers.activities import router as activities_router
from app.routers.auth import router as auth_router
from app.routers.game import router as game_router
from app.routers.map import router as map_router
from app.routers.missions import router as missions_router

app = FastAPI(
    title="LIFE RPG API",
    version="0.2.0",
    description="Private personal game API for LIFE RPG.",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in get_settings().cors_origins.split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token", "X-Bootstrap-Token", "Idempotency-Key"],
)

app.include_router(auth_router)
app.include_router(missions_router)
app.include_router(map_router)
app.include_router(game_router)
app.include_router(activities_router)


@app.get("/api/v1/health", tags=["system"])
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "life-rpg-api", "version": "0.2.0"}

