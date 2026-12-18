# Database Contract — Draft

**Status:** Logical model baseline; physical schema and migrations are implementation artifacts to be reviewed before production.

## Principles

- PostgreSQL is the system of record.
- PostGIS is used for spatial columns and spatial queries.
- Every user-owned row is scoped to `user_id`.
- Foreign keys and database constraints enforce integrity where practical.
- Schema changes are made through Alembic migrations.
- UTC instants are stored consistently; recurrence definitions retain an explicit IANA timezone.
- Game history and XP accounting are auditable and append-oriented.
- UUID primary keys are generated server-side.
- User-owned parent/child references should enforce same-owner relationships with composite foreign keys where practical.

## Logical entities

| Entity | Purpose | Key considerations |
|---|---|---|
| users | Authentication identity | Unique normalized login identifier; password hash only |
| profiles | Game-facing profile | One-to-one with user; no authoritative XP balance |
| user_settings | User preferences | Includes IANA timezone and locale |
| life_areas | Life-domain taxonomy | Seeded system reference rows in Personal Edition |
| missions | Reusable mission definitions | Owner, type, area, difficulty, content, archive state |
| mission_instances | Actionable occurrences | Owner, definition, stable occurrence key, due window, state |
| mission_subtasks | Reusable subtask templates | Definition-level; instance progress stored separately |
| instance_subtask_states | Per-occurrence subtask progress | Fresh state per mission occurrence |
| mission_dependencies | Directed prerequisites | Same-owner references; cycle validation in domain layer |
| mission_locations | Optional mission geography | PostGIS geography(Point, 4326) proposal |
| saved_places | User-saved map points | Owner and GiST spatial index |
| game_events | Append-oriented domain history | Owner, type, aggregate ID, schema version, payload, occurred_at |
| xp_transactions | Append-only XP ledger | Owner, source event, signed amount, idempotency identity, correction reference |
| achievements / user_achievements | Future progression features | Deferred from Personal Edition unless gameplay requires them |

## Required integrity properties

- A user cannot read or mutate another user's records.
- Mission instances reference a valid mission definition and the same owner.
- One mission definition cannot have two instances with the same occurrence key.
- Completion, event creation, and XP ledger insertion are one database transaction.
- One qualifying source event cannot create duplicate XP awards.
- Corrections add compensating ledger rows; historical transactions are not edited or deleted.
- Spatial columns have an explicit SRID and spatial index.
- Recurrence generation is idempotent for a given schedule occurrence.

## Mission and occurrence separation

A mission definition describes the reusable objective. An instance is a concrete actionable occurrence. A one-time mission receives one stable instance; a recurring mission receives a new instance for each schedule slot. The unique occurrence key is derived from the schedule version and intended local slot, not the current UTC offset.

Subtask templates are attached to the definition; per-instance state is separate so recurring occurrences do not inherit prior completion. Whether subtasks are required for completion remains a game-rule decision.

## Ownership-safe references

For user-owned records, prefer unique constraints on (user_id, id) and composite foreign keys (user_id, parent_id). This prevents cross-owner references at the database layer even if a service query is incorrect.

## Retention and deletion

- Archive definitions instead of hard-deleting records with history.
- Completed instances and their events remain auditable.
- Do not cascade-delete completed instances or game events when a definition is archived.
- User data deletion, if later supported, requires an explicit retention and cascading policy.

## Spatial model

Use PostGIS `geography(Point, 4326)` for real-world distance-oriented queries unless a measured requirement dictates geometry. API GeoJSON coordinates are longitude, latitude. Add GiST indexes. Mission location is optional; no continuous user-location history is stored.

## Open decisions

- Exact mission lifecycle and archive behavior.
- Whether dependencies attach to definitions, instances, or milestones.
- Subtask required/optional behavior.
- Recurrence grammar, DST, missed occurrences, pause/resume, and schedule edits.
- XP reversal authorization and reason requirements.
- Map provider and geocoding integration.
