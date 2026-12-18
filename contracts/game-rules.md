# Game Rules Contract

**Status:** Gameplay baseline approved by product owner on 2026-12-14.  
**Rule authority:** backend Game Engine.

## Authority and invariants

The backend is the sole authority for mission eligibility, lifecycle transitions, completion validation, difficulty evaluation, XP awards/corrections, level calculation, reward grants, and recurrence generation.

1. Completion, game event, and XP ledger writes are atomic.
2. Retried completion cannot award XP twice.
3. Corrections are compensating transactions and preserve original history.
4. Recurrence generation is idempotent and uses an explicit IANA timezone.
5. Client-provided XP values are ignored.
6. Ownership is checked before every state transition.
7. Editing a mission definition never rewrites completed history.
8. The same completion event cannot produce duplicate awards of the same kind.
9. XP is never removed for inactivity, missed daily missions, or broken streaks.

## Approved mission types

| Type | Meaning | Approved behavior |
|---|---|---|
| Main Mission | Major, long-running life objective | Milestones may provide progress rewards; completion gives the major reward |
| Side Mission | Supporting or optional objective | Moderate reward; may be linked to a Main Mission |
| Daily Mission | Daily recurring objective | One occurrence per local calendar day in the player's IANA timezone |
| Activity | Flexible logged action | Journal and statistics record; no automatic XP |
| Challenge | Time-bounded or rule-based test | Uses explicit deadline/attempt rules; reward granted only after server validation |

## Mission definition and occurrence

A mission definition is reusable configuration. A mission occurrence is a specific actionable instance. A completion event is an immutable fact. An XP transaction is an auditable ledger entry caused by an eligible game event.

Approved occurrence states:
- **Available** — eligible to begin or complete.
- **In Progress** — work has started.
- **Completed** — successfully completed; terminal historical state.
- **Cancelled** — deliberately stopped before completion; no reward.
- **Expired** — deadline or daily period passed without completion; no reward.

An incomplete occurrence can be cancelled. Completed occurrences cannot be reopened through ordinary editing. If a completion was recorded incorrectly, an explicit correction creates compensating ledger entries and preserves the original event.

Mission definitions are versioned and may be archived. Editing a non-daily definition updates descriptive fields on its active occurrences, but completed/cancelled/expired history is immutable. The current daily occurrence retains its original snapshot; the next local-day occurrence uses the new definition version. Subtask templates are replaced for future occurrences, while existing occurrence checklists remain unchanged. Archiving stops future daily generation but does not cancel an already-created active occurrence.

## Subtasks

- Subtasks are optional by default.
- A mission may explicitly require all subtasks before completion.
- Subtasks do not award XP independently in Personal Edition.
- Parent mission completion awards once.
- Ordering is optional; when enabled, later subtasks unlock after earlier ones.
- Recurring occurrences receive fresh subtask state.
- Each occurrence snapshots the definition version and the `requires_all_subtasks` rule; later definition edits cannot change completion eligibility for an existing occurrence.
- Changes to subtask templates do not rewrite existing occurrence checklists.

## Daily missions and timezone

- Each player has an explicit IANA timezone; the browser timezone may be suggested during initial setup but the player setting is authoritative.
- Each daily occurrence belongs to one local calendar date.
- A new occurrence becomes available at the next local midnight.
- An unfinished occurrence expires at the end of its local date.
- Missed occurrences remain visible in history as expired.
- Missing a day grants no XP but causes no XP loss, level loss, or streak penalty.
- Downtime is reconciled deterministically on the next server sync; no completion is inferred.
- Daylight-saving transitions follow local calendar dates, not fixed 24-hour durations.
- The API reconciles missed slots on authenticated game sync; no background scheduler is required for correctness.
- If the server was offline, each missed local date since the definition was created is backfilled as Expired on the next sync; no completion is inferred.
- Each daily definition has a stable occurrence key per local date. Generation is serialized per player and backed by a unique database constraint.
- Each generated occurrence snapshots its title, description, difficulty, life area, reward, timezone, local date, local-midnight availability/deadline, and a fresh copy of its subtasks.

## Activities

Activities are quick journal records with title, life area, timestamp, optional duration, note, and optional location. Activities can be edited; each edit records before/after snapshots and increments the activity version. Delete is a soft-delete that removes the entry from the normal journal but retains its data and audit event. Deleted entries can be restored. Create, edit, delete, and restore never grant XP. If an activity needs a goal and reward, it should be represented as a mission or challenge.

## Dependencies and chains

Mission links have explicit kinds:
- **Related** — informational, never blocks.
- **Supports** — informational, never blocks.
- **Unlocks after** — hard prerequisite; target is ineligible until prerequisite completion.

Mission type alone never creates an automatic dependency. The UI must explain why a locked mission is unavailable. Self-dependencies and cycles are rejected. Both ends must belong to the same owner.

## Progression and rewards

Progression is **hybrid**:
- Small repeatable actions provide modest, visible momentum.
- Side missions provide moderate rewards.
- Main missions and meaningful milestones provide substantially larger rewards.
- Difficulty may adjust rewards using server-side rules.
- No inactivity, missed-day, or broken-streak penalties.

Exact XP amounts, level thresholds, and difficulty multipliers are tuning parameters and must be validated through playtesting. Do not treat illustrative ratios in the proposal as final balancing values.

## XP ledger and corrections

- Awarded XP is never silently edited or deleted.
- A correction is a separate compensating transaction with a reason and a reference to the original transaction.
- Current Personal Edition correction flow supports partial or full negative reversals of an original positive award; it cannot modify the original transaction or reverse more than the remaining award.
- Positive XP adjustments are a separate future grant workflow and are not exposed by the current correction endpoint.
- Journal history displays both original award and correction.
- Level is derived from the resulting XP balance.
- Normal play does not subtract XP.

## Completion transaction

```mermaid
sequenceDiagram
  participant UI as Frontend
  participant API as Backend API
  participant Engine as Game Engine
  participant DB as PostgreSQL
  UI->>API: Complete occurrence + idempotency key
  API->>Engine: Authenticated command
  Engine->>DB: Begin transaction / lock owned occurrence
  Engine->>Engine: Validate state and required subtasks
  Engine->>DB: Transition + append game event
  Engine->>DB: Append XP transaction
  Engine->>DB: Commit
  API-->>UI: Authoritative occurrence + progression
```

A retry with the same idempotency key replays the original response. A different key cannot award again for the same completed occurrence. A correction requires a reason and preserves the original event.

## Recurrence invariants

Every recurring schedule has a schedule version, IANA timezone, local slot, and stable occurrence key. The key is unique per schedule slot. Generation must be safe under retry and concurrency. Historical occurrence timestamps and schedule snapshots are preserved. Timezone edits affect future slots only; already generated occurrences are not rewritten.

## Map domain

Mission location is optional. Coordinates use longitude/latitude in API GeoJSON. Store geographic points with PostGIS geography Point SRID 4326. Map features are owner-scoped read models. Location permission is optional; continuous background tracking is out of scope.

## Required tests

- Every approved lifecycle transition and every rejected transition.
- Cancellation and expiration never award XP.
- Completion with required incomplete subtasks is rejected.
- Optional subtasks do not block completion.
- Duplicate and concurrent completion award once.
- Corrections preserve original ledger history.
- Local-day boundaries and DST are deterministic.
- Missed daily occurrences expire without penalties.
- Activities create journal records without XP.
- Explicit prerequisite blocks until prerequisite is completed.
- Related/supports links never block.
- Dependency cycles and cross-owner links are rejected.
- Recurrence generation is idempotent.
