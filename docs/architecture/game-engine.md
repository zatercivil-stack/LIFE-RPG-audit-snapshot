# Game Engine Domain Specification

**Status:** Orchestrator proposal; gameplay semantics require owner approval.  
**Critical boundary:** no numeric balancing values are approved here.

## 1. Domain objects

- **Mission definition:** reusable objective, content, type, life area, configuration.
- **Mission instance:** one actionable occurrence of a definition. A non-recurring mission has one instance; recurring missions have distinct instances.
- **Subtask definition:** reusable step template attached to a mission definition.
- **Instance subtask state:** progress of a specific subtask for one mission instance.
- **Dependency:** directed prerequisite relation with explicit source/target semantics.
- **Game event:** immutable fact about a domain transition.
- **XP transaction:** signed ledger entry caused by a qualifying event.
- **Recurrence rule:** schedule that deterministically creates mission instances.

## 2. Candidate mission lifecycle

The following is a conservative technical candidate, not an approved gameplay rule:

```mermaid
stateDiagram-v2
  [*] --> active
  active --> completed: valid completion
  active --> cancelled: owner cancels occurrence
  active --> skipped: explicit skip / expiry policy
  cancelled --> active: restore if policy permits
  skipped --> active: reopen if policy permits
  completed --> [*]
```

Important distinction:
- Definition lifecycle (active / archived) is separate from instance lifecycle.
- Completed instances should be terminal for ordinary user actions.
- Corrections should be explicit events, not destructive history edits.
- Whether cancellation, skipping, reopening, or expiry exist is a product decision.
- Do not implement the candidate transitions until the owner-facing behavior is selected.

## 3. Mission type intent

| Type | Domain intent | Unresolved semantics |
|---|---|---|
| Main Mission | Major multi-stage life objective | Milestones, progress roll-up, campaign behavior |
| Side Mission | Optional/supporting objective | Parent link, dependency and unlock behavior |
| Daily Mission | Repeating daily objective | Local-day boundary, missed days, streaks |
| Activity | Flexible logged real-world activity | Event log vs completable mission, XP eligibility |
| Challenge | Bounded test with explicit success condition | Deadline, attempts, scoring, rewards |

Types must have distinct product meaning, not merely different colors or icons.

## 4. Subtasks and completion

Recommended technical model: reusable subtask definitions plus per-instance subtask state. A recurring mission must receive fresh subtask state for each occurrence.

Unresolved product rules:
- Are subtasks optional, required, or configurable per mission?
- Can a mission complete with incomplete subtasks?
- Are subtasks ordered?
- Do subtasks independently grant XP? Default technical recommendation: no independent award unless explicitly designed.
- Can a user edit subtasks after an instance begins, and how are historical snapshots preserved?

## 5. Dependencies and chains

A dependency is a directed relation: target mission becomes eligible only when its prerequisite condition is satisfied. The product must decide whether dependencies attach to definitions, instances, or milestones.

Technical invariants:
- No self-dependency.
- No cycles.
- Ownership must match across both ends.
- Eligibility is evaluated server-side.
- Dependency changes must not rewrite historical completion facts.

## 6. Recurrence engine

Required deterministic inputs:
- recurrence definition
- IANA timezone
- local schedule slot / intended local date
- schedule version
- stable occurrence key

Required guarantees:
- unique occurrence key per mission schedule slot
- idempotent generation under retry
- safe concurrent generation
- no dependence on server machine timezone
- preserve historical occurrence timestamps and schedule snapshot

Owner decisions required:
- What counts as a day boundary?
- What happens to missed daily instances: expire, remain open, or become skipped?
- Are missed instances eligible for completion?
- How do pause/resume and schedule edits affect already generated instances?
- Does timezone change alter future slots immediately?
- Are backfilled instances created after downtime?
- Are daylight-saving nonexistent/ambiguous local times shifted, skipped, or resolved by a fixed policy?

## 7. Completion and XP event sequence

```mermaid
sequenceDiagram
  participant UI as Frontend
  participant API as Backend API
  participant Engine as Game Engine
  participant DB as PostgreSQL
  UI->>API: Complete instance + idempotency key
  API->>Engine: Authenticated actor + command
  Engine->>DB: Begin transaction / lock owned instance
  Engine->>Engine: Validate state and requirements
  Engine->>DB: Transition + append game event
  Engine->>DB: Append XP transaction (if eligible)
  Engine->>DB: Commit
  API-->>UI: Authoritative updated instance + progression
```

Invariants:
- Frontend-supplied XP is ignored.
- Completion, event, and XP ledger are atomic.
- Concurrent duplicate requests produce one completion and one award.
- Same idempotency key replays the original response.
- A different key cannot award again for the same completed occurrence.
- Reversal is a compensating transaction with a reason and link to original.
- Game events and XP transactions are auditable.

## 8. Progression model options (no selection made)

The owner should choose the intended feel, not calculate formulas. Present three candidate models once the full gameplay loop is visible:
1. **Steady:** predictable XP per mission tier; frequent early levels; smooth long-term progression.
2. **Milestone-driven:** modest routine rewards; meaningful level gains for major objectives and chains.
3. **Hybrid:** routine activity creates visible momentum; major missions provide larger milestone progress.

Before choosing, show concrete examples using fictional tasks and explain how often a level-up would occur. Numeric values remain unapproved until that review.

## 9. Map domain

- Mission location is optional.
- Coordinates are longitude/latitude in API GeoJSON.
- Store real-world points using PostGIS geography Point SRID 4326 unless a query requirement dictates otherwise.
- Map feature responses should be a read model containing only fields needed for display and filtering.
- Filtering must use authoritative mission state and owner scope.
- User location permission is optional; no continuous tracking in Personal Edition by default.
- Renderer, tile source, geocoder, and search provider are separate components.

## 10. Domain test matrix

- one-time mission creation yields one instance
- recurrence yields distinct instances
- repeated generation does not duplicate
- concurrent generation does not duplicate
- completion succeeds once
- duplicate completion never duplicates XP
- invalid transition rejected
- owner isolation enforced
- subtask state resets between recurrence instances
- dependency cycle rejected
- no-location mission works in all core flows
- timezone and DST cases are deterministic
- XP correction preserves original history

All gameplay semantics marked unresolved must remain blocked from implementation until approved.
