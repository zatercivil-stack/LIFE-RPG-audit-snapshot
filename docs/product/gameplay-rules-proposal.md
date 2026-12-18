# Gameplay Rules Proposal — Personal Edition

**Version:** 0.1  
**Status:** Approved by the product owner on 2026-12-14. Binding implementation baseline for Personal Edition.  
**Purpose:** Resolve the smallest set of gameplay decisions needed to implement the first complete game loop without inventing behavior during coding.

## Recommended direction

LIFE RPG should reward consistency without turning ordinary life into a punishment system. The game should make progress visible every day, while reserving the biggest rewards for meaningful goals. Missed days must not erase prior progress. The player should remain in control of their missions.

## 1. Progression: hybrid

**Recommendation: approve hybrid progression.**

- Small, repeatable actions give modest XP and visible momentum.
- Side missions give moderate rewards.
- Main missions and meaningful milestones give substantially larger rewards.
- Difficulty changes the reward, but the user never enters an XP amount manually.
- Levels should come often enough at the beginning to teach the loop, then gradually require more sustained progress.
- No XP loss for inactivity, missed daily missions, or a broken streak.

**Example (illustrative only; values are not final):**

| Action | Relative reward |
|---|---:|
| Small daily objective | 1× |
| Normal side mission | 2–3× |
| Difficult side mission | 3–5× |
| Main mission milestone | 5–8× |
| Main mission completion | 8–12× |

Exact XP numbers and level thresholds will be balanced after the first playable loop. The ratios communicate intended reward hierarchy, not final tuning.

## 2. Daily missions: local calendar day, no punishment

**Recommendation: use the player's selected IANA timezone, defaulted from the browser at first setup and editable in settings.**

- A daily occurrence belongs to one local calendar date.
- A new occurrence becomes available at local midnight.
- An unfinished occurrence expires at the end of its local day; it does not silently roll over.
- Missing a day grants no XP but removes no XP and does not damage the player's level.
- A missed occurrence remains visible in history as missed/expired.
- No streak penalty in Personal Edition. Streaks may be displayed as optional statistics later.
- If the application was offline at midnight, the next server sync generates the missing occurrence history deterministically. It does not award completion automatically.
- Daylight-saving transitions follow the calendar date in the selected timezone, not a fixed 24-hour duration.

This makes “today” predictable when travelling and avoids the server's timezone changing the player's game day.

## 3. Mission lifecycle and subtasks: player control, completed history stays immutable

**Recommendation: separate reusable mission definitions from occurrences and use these occurrence states:**

- **Available** — can be started or completed.
- **In progress** — the player has begun work.
- **Completed** — successfully completed; historical fact, not editable back into an open state.
- **Cancelled** — the player deliberately stopped this occurrence.
- **Expired** — a time-limited occurrence passed its deadline without completion.

Rules:
- One-time missions stay available until completed, cancelled, or archived at definition level.
- Editing a mission definition does not rewrite already completed history.
- An incomplete occurrence may be cancelled. A cancelled occurrence does not award XP.
- A completed occurrence cannot be reopened through ordinary editing.
- If a completion was recorded by mistake, an explicit correction creates compensating ledger entries and preserves the original event.
- Subtasks are optional by default. A mission may be configured to require all subtasks before completion.
- Subtasks do not award XP independently in the first release; the parent mission awards once.
- Subtask order is optional. When order is enabled, later subtasks unlock after earlier ones.
- Recurring occurrences receive fresh subtask checklists.

## 4. Activities: journal first, rewards only when explicitly configured

**Recommendation: Activities are quick logs, not missions by default.**

- A user can record an activity with a title, life area, date/time, optional duration, note, and optional location.
- Logging an activity does not automatically grant XP. This avoids farming rewards by repeatedly logging trivial actions.
- If an activity represents a real objective, the user should create a mission or challenge for it.
- Activity logs appear in the journal and statistics.
- A later edition may add configurable activity goals and bounded rewards, but that is not required for Personal Edition.

## 5. Main and Side Mission chains: soft links by default

**Recommendation: prerequisites are optional and explicit.**

- A mission can be linked to another mission as “related”, “supports”, or “unlocks after”.
- Related/supporting links never block completion.
- “Unlocks after” is a hard prerequisite and blocks the target until the prerequisite is completed.
- Main/Side type alone never creates an automatic dependency.
- The interface clearly shows why a mission is locked.
- Cycles and self-dependencies are rejected.

This allows story-like mission chains without making every supporting task mandatory.

## 6. XP corrections: append-only compensation

**Recommendation: never delete or silently edit awarded XP.**

- Normal play only adds XP.
- An authorized correction records a separate negative or positive compensating ledger entry, a reason, and a link to the original transaction.
- The journal shows both the original award and correction.
- The level is recalculated from the resulting XP balance.
- There is no penalty for missed days or inactivity.

This is the only approach that preserves an honest progression history and makes mistakes auditable.

## Approved decisions

The product owner approved all six rules on 2026-12-14:

1. Hybrid progression: small regular rewards, larger mission/milestone rewards.
2. Daily missions use the player's local timezone; missed occurrences expire without XP or penalties.
3. Incomplete missions can be cancelled; completed history cannot be reopened normally; subtasks are optional unless a mission requires them.
4. Activities are journal entries without automatic XP.
5. Mission chains are soft by default; only explicitly configured prerequisites lock a mission.
6. XP corrections use visible compensating entries; XP is never silently removed.

Implementation must preserve these semantics. Changes to player-facing rules require explicit product-owner approval.
