from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import AuthSession, User, UserSettings
from app.security import (
    generate_opaque_token,
    hash_password,
    hash_session_token,
    verify_password,
)

router = APIRouter(prefix="/api/v1/auth", tags=["authentication"])


class Credentials(BaseModel):
    login: str = Field(min_length=3, max_length=190)
    password: str = Field(min_length=12, max_length=256)


class ProfileUpdate(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    timezone: str = Field(min_length=1, max_length=64)
    locale: str = Field(default="ru-RU")

    @field_validator("locale")
    @classmethod
    def validate_locale(cls, value: str) -> str:
        if value not in {"ru-RU", "en-US"}:
            raise ValueError("locale must be ru-RU or en-US")
        return value

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("display_name must not be empty")
        return normalized

    @field_validator("timezone")
    @classmethod
    def validate_profile_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("timezone must be a valid IANA timezone") from exc
        return value


class BootstrapCredentials(Credentials):
    display_name: str = Field(default="Player", min_length=1, max_length=80)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("timezone must be a valid IANA timezone") from exc
        return value


def _normalized_login(value: str) -> str:
    return value.strip().casefold()


def _issue_session(db: Session, user: User, response: Response) -> None:
    settings = get_settings()
    raw_token = generate_opaque_token()
    csrf_token = generate_opaque_token()
    expires_at = datetime.now(UTC) + timedelta(seconds=settings.session_ttl_seconds)
    db.add(
        AuthSession(
            user_id=user.id,
            token_hash=hash_session_token(raw_token),
            csrf_token_hash=hash_session_token(csrf_token),
            expires_at=expires_at,
        )
    )
    db.commit()
    response.set_cookie(
        settings.session_cookie_name,
        raw_token,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    response.set_cookie(
        f"{settings.session_cookie_name}_csrf",
        csrf_token,
        max_age=settings.session_ttl_seconds,
        httponly=False,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    settings = get_settings()
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    session = db.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == hash_session_token(raw_token),
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > datetime.now(UTC),
        )
    )
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")
    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account unavailable")
    return user


def require_csrf(
    request: Request,
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
    db: Session = Depends(get_db),
) -> None:
    settings = get_settings()
    raw_session = request.cookies.get(settings.session_cookie_name)
    csrf_cookie = request.cookies.get(f"{settings.session_cookie_name}_csrf")
    if not raw_session or not csrf_cookie or not x_csrf_token:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF token required")
    if not secrets.compare_digest(csrf_cookie, x_csrf_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF token mismatch")
    session = db.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == hash_session_token(raw_session),
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > datetime.now(UTC),
        )
    )
    if session is None or not secrets.compare_digest(
        session.csrf_token_hash, hash_session_token(csrf_cookie)
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid CSRF token")


@router.post("/bootstrap", status_code=status.HTTP_201_CREATED)
def bootstrap_owner(
    payload: BootstrapCredentials,
    request: Request,
    response: Response,
    x_bootstrap_token: str | None = Header(default=None, alias="X-Bootstrap-Token"),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    configured_token = get_settings().bootstrap_token
    if not configured_token or not x_bootstrap_token or not secrets.compare_digest(
        configured_token, x_bootstrap_token
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    # Serialize first-owner provisioning across API workers. A plain count-then-insert
    # check can race when two bootstrap requests arrive at the same time.
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(731946205118)"))
    if db.scalar(select(func.count()).select_from(User)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Owner already initialized")
    login = _normalized_login(payload.login)
    user = User(normalized_login=login, password_hash=hash_password(payload.password))
    db.add(user)
    db.flush()
    db.add(
        UserSettings(
            user_id=user.id,
            timezone=payload.timezone,
            display_name=payload.display_name.strip(),
        )
    )
    db.flush()
    _issue_session(db, user, response)
    return {"id": str(user.id), "login": user.normalized_login, "display_name": payload.display_name.strip()}


@router.post("/login")
def login(
    payload: Credentials,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    user = db.scalar(select(User).where(User.normalized_login == _normalized_login(payload.login)))
    if user is None or not user.is_active or not verify_password(user.password_hash, payload.password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    _issue_session(db, user, response)
    settings = user.settings
    return {
        "id": str(user.id),
        "login": user.normalized_login,
        "display_name": settings.display_name if settings else "Player",
    }


@router.get("/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict[str, object]:
    settings = db.get(UserSettings, user.id)
    return {
        "id": str(user.id),
        "login": user.normalized_login,
        "display_name": settings.display_name if settings else "Player",
        "timezone": settings.timezone if settings else "UTC",
        "locale": settings.locale if settings else "ru-RU",
    }


@router.patch("/me", dependencies=[Depends(require_csrf)])
def update_me(
    payload: ProfileUpdate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    settings = db.get(UserSettings, user.id)
    if settings is None:
        settings = UserSettings(user_id=user.id)
        db.add(settings)
    settings.display_name = payload.display_name
    settings.timezone = payload.timezone
    settings.locale = payload.locale
    db.commit()
    db.refresh(settings)
    return {
        "id": str(user.id),
        "login": user.normalized_login,
        "display_name": settings.display_name,
        "timezone": settings.timezone,
        "locale": settings.locale,
    }


@router.post("/logout", dependencies=[Depends(require_csrf)])
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    settings = get_settings()
    raw_token = request.cookies.get(settings.session_cookie_name)
    if raw_token:
        session = db.scalar(
            select(AuthSession).where(AuthSession.token_hash == hash_session_token(raw_token))
        )
        if session and session.revoked_at is None:
            session.revoked_at = datetime.now(UTC)
            db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.delete_cookie(f"{settings.session_cookie_name}_csrf", path="/")
    return {"status": "logged_out"}
