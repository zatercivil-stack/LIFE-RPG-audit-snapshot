from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPOSITORY_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPOSITORY_ROOT / ".env",
        env_prefix="",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://life_rpg:change-this-local-password@localhost:5432/life_rpg"
    app_env: str = "development"
    bootstrap_token: str = ""
    session_cookie_name: str = "life_rpg_session"
    session_ttl_seconds: int = 1_209_600
    cookie_secure: bool = False
    cors_origins: str = "http://localhost:3000"


@lru_cache
def get_settings() -> Settings:
    return Settings()
