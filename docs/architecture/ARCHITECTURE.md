# LIFE RPG — MVP Architecture

**Version:** 0.1-draft  
**Status:** Proposed; owner approval required before implementation

## 1. Architecture decision

Use a **modular monolith** with a separate web frontend and one API backend.

Do not use microservices for Personal Edition. Modules are separated by domain responsibility and communicate through explicit application interfaces. Deploy as a small number of containers using Docker Compose.

## 2. Logical topology

```text
Browser / PWA
    |
    | HTTPS
    v
Caddy reverse proxy
    |
    +----> Next.js frontend
    |
    +----> FastAPI /api
                |
                +---- Auth & Users
                +---- Missions
                +---- Game Engine / Progression
                +---- Geography
                +---- Activity Journal
                +---- Statistics
                |
                v
          PostgreSQL + PostGIS

Optional later: Redis (cache / queue / rate limiting only when justified)
```

## 3. Frontend

Proposed:
- Next.js App Router
- React
- TypeScript
- Tailwind CSS
- TanStack Query for server state and API cache
- Zustand for local cross-component UI state only
- MapLibre GL JS for map rendering

Rules:
- No authoritative game rules in UI components.
- Do not duplicate server data in Zustand.
- API types should be generated from or checked against the OpenAPI contract.
- Map rendering components must not own mission business logic.
- Visual components must follow the approved GTA VI-inspired design system.

## 4. Backend

Proposed:
- Python
- FastAPI
- Pydantic
- SQLAlchemy
- Alembic
- PostgreSQL + PostGIS

Initial domain modules:
- auth
- users / profiles
- life_areas
- missions
- game / progression
- geography / places
- activity / events
- statistics

Each module owns its domain behavior and persistence boundary. Cross-module operations use explicit services / interfaces rather than importing another module's internal implementation.

## 5. Game authority and transactional boundaries

The backend owns:
- Mission eligibility and lifecycle transitions.
- Subtask and dependency validation.
- Recurrence occurrence generation.
- XP calculation and award.
- Level calculation.
- Reward issuance.
- Event and history creation.

Mission completion must execute as one database transaction:
1. Validate actor ownership and current occurrence state.
2. Validate completion requirements.
3. Transition the occurrence to completed.
4. Write the domain event.
5. Write an XP ledger transaction with a stable idempotency key.
6. Update or derive progression state.
7. Commit atomically.

A retry must not award XP twice. Corrections must be compensating ledger transactions, not destructive edits.

## 6. Data ownership and multi-user readiness

All user-owned records must be scoped to `user_id`. Authorization must be enforced server-side for every read and write. Do not rely on frontend filtering.

Initial usage may be restricted to one owner, but schema design must not assume globally shared personal missions or a single hard-coded user.

## 7. Data model direction

Candidate entities:
- users
- profiles
- user_settings
- life_areas
- missions (mission definitions)
- mission_instances (occurrences / actionable instances)
- mission_subtasks
- mission_dependencies
- mission_locations
- saved_places
- game_events
- xp_transactions
- achievements
- user_achievements

This is a conceptual inventory, not an approved physical schema. Normalize only where domain behavior requires it; avoid premature generic frameworks.

## 8. Geography

- MapLibre GL JS renders the map.
- PostGIS stores and queries spatial data.
- Coordinates and geometry must use an explicitly documented SRID and consistent API representation.
- Mission location is optional.
- Tile, geocoding, and search providers are separate decisions from the map renderer.
- Provider terms, attribution, rate limits, cost, privacy, and production suitability must be checked before selection.
- Do not assume the public OpenStreetMap tile servers are a free production tile backend.

## 9. Authentication and security direction

Proposed baseline:
- Private account provisioning for the first owner.
- Secure server-managed sessions.
- HttpOnly, Secure (in production), SameSite cookies.
- CSRF protection appropriate to the chosen cookie/session architecture.
- Argon2id if passwords are stored locally.
- Rate limits on authentication endpoints.
- Secrets only through environment / secret management, never committed.
- Authorization tests for cross-user access.

The exact credential and recovery model remains open.

## 10. Infrastructure

Initial deployment shape:
- Caddy as HTTPS reverse proxy.
- Frontend container.
- Backend container.
- PostgreSQL/PostGIS container with persistent volume.
- Docker Compose for orchestration.
- Linux VPS.

Redis is excluded from mandatory MVP infrastructure. Add it only for a demonstrated need, with a documented operational reason.

Production deployment, migrations, backups, restore, and rollback must be documented and approved before execution.

## 11. API design

- Version API under `/api/v1`.
- REST for initial CRUD and domain commands.
- Pydantic request / response schemas.
- Stable error envelope and validation semantics.
- OpenAPI generated by FastAPI and checked against committed contracts.
- Commands that mutate game state must be explicit and idempotent where retries are possible.

Detailed endpoint and schema contracts are separate deliverables.

## 12. Testing strategy

- Backend unit tests for domain rules.
- Database integration tests for transactionality, constraints, and PostGIS behavior.
- API tests for auth, ownership, validation, and error handling.
- Frontend component and interaction tests.
- Contract tests between frontend and backend.
- End-to-end tests for sign-in, mission lifecycle, map display, completion, XP, and journal.
- Migration upgrade tests from an empty database.

## 13. Architecture decision gates

Before implementation, approve:
1. PRD and core user journeys.
2. Mission lifecycle and recurrence model.
3. XP / progression contract.
4. API and database contracts.
5. Authentication approach.
6. Tile / geocoding provider strategy.
7. Design system and screen hierarchy.
