from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import MissionOccurrence, User
from app.routers.auth import current_user

router = APIRouter(prefix="/api/v1/map", tags=["map"])

MAX_FEATURES = 2_000
DEFAULT_FEATURES = 500


@router.get("/features")
def map_features(
    west: float | None = Query(default=None, ge=-180, le=180),
    south: float | None = Query(default=None, ge=-90, le=90),
    east: float | None = Query(default=None, ge=-180, le=180),
    north: float | None = Query(default=None, ge=-90, le=90),
    limit: int = Query(default=DEFAULT_FEATURES, ge=1, le=MAX_FEATURES),
    offset: int = Query(default=0, ge=0, le=1_000_000),
    q: str | None = Query(default=None, min_length=1, max_length=160),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Return the owner's geolocated mission occurrences as a bounded GeoJSON collection.

    Supply all four bbox coordinates to restrict results to the visible map area.
    A west value greater than east is supported for antimeridian-crossing bounds.
    """
    bounds = (west, south, east, north)
    if any(value is not None for value in bounds):
        if any(value is None for value in bounds):
            raise HTTPException(
                status_code=422,
                detail="west, south, east and north must be supplied together",
            )
        assert west is not None and south is not None and east is not None and north is not None
        if south >= north:
            raise HTTPException(
                status_code=422,
                detail="south must be less than north",
            )

    statement = (
        select(
            MissionOccurrence.id,
            MissionOccurrence.title_snapshot,
            MissionOccurrence.description_snapshot,
            MissionOccurrence.difficulty_snapshot,
            MissionOccurrence.xp_award,
            MissionOccurrence.mission_type_snapshot,
            MissionOccurrence.life_area_snapshot,
            MissionOccurrence.status,
            MissionOccurrence.location_longitude,
            MissionOccurrence.location_latitude,
            MissionOccurrence.due_at,
        )
        .where(
            MissionOccurrence.user_id == user.id,
            MissionOccurrence.location_latitude.is_not(None),
            MissionOccurrence.location_longitude.is_not(None),
        )
    )

    if q is not None and q.strip():
        search_pattern = f"%{q.strip()}%"
        statement = statement.where(
            or_(
                MissionOccurrence.title_snapshot.ilike(search_pattern),
                MissionOccurrence.life_area_snapshot.ilike(search_pattern),
                MissionOccurrence.description_snapshot.ilike(search_pattern),
            )
        )
    elif west is not None and south is not None and east is not None and north is not None:
        longitude_filter = (
            MissionOccurrence.location_longitude >= west,
            MissionOccurrence.location_longitude <= east,
        )
        if west <= east:
            statement = statement.where(*longitude_filter)
        else:
            statement = statement.where(
                or_(
                    MissionOccurrence.location_longitude >= west,
                    MissionOccurrence.location_longitude <= east,
                )
            )
        statement = statement.where(
            MissionOccurrence.location_latitude >= south,
            MissionOccurrence.location_latitude <= north,
        )

    rows = db.execute(
        statement.order_by(MissionOccurrence.created_at.desc(), MissionOccurrence.id.desc()).offset(offset).limit(limit + 1)
    ).all()
    has_more = len(rows) > limit
    rows = rows[:limit]

    features = [
        {
            "type": "Feature",
            "id": str(row.id),
            "geometry": {
                "type": "Point",
                "coordinates": [row.location_longitude, row.location_latitude],
            },
            "properties": {
                "kind": "mission",
                "title": row.title_snapshot,
                "description": row.description_snapshot,
                "difficulty": row.difficulty_snapshot.value,
                "xp_award": row.xp_award,
                "mission_type": row.mission_type_snapshot.value,
                "life_area": row.life_area_snapshot,
                "status": row.status.value,
                "due_at": row.due_at.isoformat() if row.due_at else None,
            },
        }
        for row in rows
    ]
    return {
        "type": "FeatureCollection",
        "features": features,
        "meta": {"limit": limit, "offset": offset, "has_more": has_more},
    }
