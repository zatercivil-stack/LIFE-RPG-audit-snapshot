"""Persistent, idempotent player achievements."""
from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from app.models import (
    AchievementUnlock,
    ActivityLog,
    MissionOccurrence,
    MissionStatus,
    XPTransaction,
)

ACHIEVEMENTS = (
    ("first_mission","Первый шаг","Заверши первую миссию.","missions","missions",1),
    ("missions_5","Вошёл во вкус","Заверши 5 миссий.","missions","missions",5),
    ("missions_10","На дистанции","Заверши 10 миссий.","missions","missions",10),
    ("missions_25","Постоянство","Заверши 25 миссий.","missions","missions",25),
    ("xp_100","Первая сотня","Заработай 100 XP.","progress","xp",100),
    ("xp_500","Набирая темп","Заработай 500 XP.","progress","xp",500),
    ("xp_1000","Тысяча опыта","Заработай 1 000 XP.","progress","xp",1000),
    ("areas_3","Широкий взгляд","Выполни миссии в 3 сферах жизни.","exploration","areas",3),
    ("areas_5","Баланс","Выполни миссии в 5 сферах жизни.","exploration","areas",5),
    ("first_activity","Жизнь в движении","Добавь первую запись в журнал.","journal","activities",1),
    ("activities_10","Летопись","Добавь 10 записей в журнал.","journal","activities",10),
)

def evaluate_achievements(db: Session, user_id) -> list[dict[str, object]]:
    progress = {
        "missions": int(db.scalar(select(func.count()).select_from(MissionOccurrence).where(MissionOccurrence.user_id == user_id, MissionOccurrence.status == MissionStatus.COMPLETED)) or 0),
        # Current XP is the net ledger balance: corrections reduce progress.
        "xp": max(0, int(db.scalar(select(func.coalesce(func.sum(XPTransaction.amount), 0)).where(XPTransaction.user_id == user_id)) or 0)),
        "areas": int(db.scalar(select(func.count(distinct(MissionOccurrence.life_area_snapshot))).where(MissionOccurrence.user_id == user_id, MissionOccurrence.status == MissionStatus.COMPLETED)) or 0),
        "activities": int(db.scalar(select(func.count()).select_from(ActivityLog).where(ActivityLog.user_id == user_id, ActivityLog.deleted_at.is_(None))) or 0),
    }
    unlocked = {row.achievement_key: row for row in db.scalars(select(AchievementUnlock).where(AchievementUnlock.user_id == user_id)).all()}
    now = datetime.now(UTC)
    for key, _title, _description, _category, metric, target in ACHIEVEMENTS:
        if progress[metric] >= target and key not in unlocked:
            row = AchievementUnlock(user_id=user_id, achievement_key=key, unlocked_at=now)
            db.add(row)
            unlocked[key] = row
    db.flush()
    return [{"key":key,"title":title,"description":description,"category":category,"metric":metric,"target":target,"progress":min(progress[metric],target),"unlocked":key in unlocked,"unlocked_at":unlocked[key].unlocked_at.isoformat() if key in unlocked else None} for key,title,description,category,metric,target in ACHIEVEMENTS]
