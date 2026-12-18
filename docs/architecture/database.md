# Database Architecture Specification

**Status:** Orchestrator proposal; conceptual until reviewed.  
**Database:** PostgreSQL + PostGIS.  
**Schema changes:** Alembic migrations only.

## 1. Design rules

- Every user-owned entity has `user_id`.
- UUID primary keys.
- Use `timestamptz` for instants; UTC at rest.
- Recurrence rules retain an IANA timezone identifier.
- Use database constraints for uniqueness and referential integrity.
- Immutable history is append-only by application policy.
- Avoid speculative generalized entity/value frameworks.

## 2. Proposed entity map

```mermaid
erDiagram
  users ||--|| profiles : owns
  users ||--o{ user_settings : configures
  users ||--o{ life_areas : owns
  users ||--o{ missions : creates
  missions ||--o{ mission_instances : schedules
  missions ||--o{ mission_subtasks : defines
  mission_instances ||--o{ instance_subtask_states : tracks
  missions ||--o{ mission_dependencies : source_or_target
  missions ||--o{ mission_locations : located_at
  users ||--o{ saved_places : saves
  users ||--o{ game_events : generates
  mission_instances ||--o{ game_events : causes
  game_events ||--o{ xp_transactions : triggers
```

This diagram is conceptual. Relationship direction and exact table shape must be finalized alongside lifecycle rules.

## 3. Tables and responsibilities

### users
Authentication identity: normalized unique login identifier, password hash (if local credentials), created/updated timestamps, disabled state. Never expose password hash through API.

### profiles
One-to-one owner profile: display name, avatar reference or controlled asset key, optional presentation fields. Do not store computed XP/level here as independent truth.

### user_settings
Owner preferences including IANA timezone, locale, theme preference, and map defaults. Timezone changes affect future recurrence evaluation only; historical occurrence boundaries must remain reproducible.

### life_areas
For the initial product, seed the standard taxonomy. Recommended schema supports system-defined rows and optional owner-defined rows without requiring custom areas to ship. Uniqueness must prevent duplicate names within the relevant scope.

### missions
Reusable definition: owner, type, life area, title, description, difficulty reference, active/archived state, optional due/scheduling configuration, recurrence rule, timestamps, optimistic version. Do not place an individual occurrence's completion status here.

### mission_instances
Concrete actionable occurrence: owner, mission definition, stable occurrence key, scheduled local date/window, UTC due instant where applicable, status, created/generated timestamps, completion timestamp, rule snapshot/version. Unique constraint on (mission_id, occurrence_key). One-time missions also receive a single stable occurrence.

### mission_subtasks
Recommended split:
- Definition subtasks belong to mission definition and describe reusable steps.
- Per-instance completion state belongs to an instance-subtask state table or immutable subtask events.
This prevents a recurring mission's previous completion from leaking into its next occurrence. Whether definition subtasks are mandatory for completion is a game rule decision.

### mission_dependencies
Directed edges between mission definitions or instances, but do not support both casually. The first release should choose one semantic level. Add unique edge constraint, prohibit self-reference, and detect cycles in domain validation. Dependency type must be explicit only if more than one type is genuinely needed.

### mission_locations
Optional association from mission to a spatial point. Use PostGIS `geography(Point, 4326)` for distance-oriented real-world queries unless a documented need requires geometry. Add GiST index. API coordinates are longitude/latitude. Never require location for mission creation or completion.

### saved_places
Owner-saved places with name, optional notes, point, category, timestamps. Keep location access optional and do not store continuous location history.

### game_events
Append-oriented domain facts: owner, event type, aggregate/resource IDs, schema version, payload JSONB, occurred_at, recorded_at, idempotency identity. Payload must be versioned and must not become an unbounded substitute for relational columns.

### xp_transactions
Append-only signed XP ledger: owner, amount, source event, transaction type, idempotency key, optional correction reference, created_at. Unique constraint on source event + award kind and on owner + idempotency key. Balance is SUM(amount) or a cached projection verifiable against the ledger. Numeric award policy is intentionally unspecified.

## 4. Ownership-safe references

Where two records are owner-scoped, references should enforce same-owner relationships where practical. One robust pattern is a unique constraint on (user_id, id) for parent tables and composite foreign keys (user_id, parent_id) from children. This makes cross-owner links structurally invalid even if a service query is faulty.

## 5. Lifecycle and retention

- Archive definitions instead of hard-deleting records that have history.
- Completed instances and their events remain auditable.
- User-initiated deletion, if later supported, requires a retention and cascading policy.
- XP corrections create new rows; historical ledger rows are never overwritten.
- Avoid cascade deletion from mission definitions into completed instances or game events.

## 6. Recurrence persistence

Persist a normalized recurrence definition plus IANA timezone. Each generated occurrence has a deterministic occurrence key representing the intended local schedule slot, not the current UTC offset. Generation must be idempotent under retries and concurrent workers.

Timezone/DST edge cases, missed occurrences, pause/resume, schedule edits, and backfill policy remain domain decisions; do not infer them from database mechanics.

## 7. Indexing baseline

Add indexes only for actual access paths:
- owner + status + due time for mission instances
- owner + updated/created time for mission lists
- unique mission + occurrence key
- owner + occurred_at for journal
- owner + created_at for XP ledger
- GiST on spatial point columns

Review query plans after realistic data volume exists.

## 8. Migration and validation gates

- Every schema change is an Alembic migration.
- CI creates an empty PostgreSQL/PostGIS database and upgrades to head.
- Test constraints and rollback behavior.
- Migration downgrade is required where safe; otherwise document why a forward-only migration is safer.
- Production backup and restore are verified before any production migration.
- Never use SQLite as the sole integration-test database for Postgres-specific constraints or PostGIS behavior.

## 9. Open decisions

- Mission status lifecycle and hard-delete/archive behavior.
- Definition vs occurrence dependency semantics.
- Subtask completion policy.
- Recurrence schedule grammar and timezone transitions.
- XP correction constraints.
- Life-area customization.
- Whether achievement entities are needed in Personal Edition.
