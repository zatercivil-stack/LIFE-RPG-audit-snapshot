# LIFE RPG — QA Acceptance Matrix

**Status:** Baseline checklist for specification and future implementation.

## 1. Foundation review

- [ ] Personal Edition scope is explicit; future commercial features are deferred.
- [ ] GTA VI / Vice City / Leonida art direction is explicit and original-IP boundaries are clear.
- [ ] Modular monolith boundaries and dependency direction are documented.
- [ ] Mission definition and occurrence are distinct.
- [ ] Mission lifecycle transitions and terminal states are specified.
- [ ] Recurrence, timezone, DST, missed-instance, pause/resume, and edit behavior are specified.
- [ ] Subtask ownership and completion requirements are specified.
- [ ] Dependency semantics and cycle policy are specified.
- [ ] XP awards, level curve, correction, and reward rules are approved.
- [ ] Activity and Challenge semantics are explicit.
- [ ] Authentication, session, CSRF, recovery, and owner provisioning are specified.
- [ ] API and database contracts agree.
- [ ] Map provider responsibilities, privacy, and cost are addressed.
- [ ] PWA offline behavior cannot create conflicting game state.
- [ ] Open decisions have named owner and resolution gate.

## 2. Backend acceptance

- [ ] All owner-scoped endpoints derive actor identity from session.
- [ ] Cross-user access tests cover list, read, update, archive, completion, map, journal, and statistics.
- [ ] Completion writes state transition, event, and XP ledger atomically.
- [ ] Concurrent completion requests award XP once.
- [ ] Idempotent retry returns a stable result.
- [ ] XP corrections are compensating entries.
- [ ] Recurrence generation is deterministic and concurrency-safe.
- [ ] Database constraints reject duplicate occurrence and ledger identities.
- [ ] Migrations upgrade an empty supported database.
- [ ] Logs do not expose credentials, tokens, or unnecessary precise location.

## 3. Frontend acceptance

- [ ] Desktop and mobile flows cover dashboard, map, missions, mission detail, journal/progression, profile, and settings.
- [ ] UI never calculates authoritative XP or mission eligibility.
- [ ] Loading, empty, error, offline, and location-denied states exist.
- [ ] Keyboard navigation and visible focus are supported.
- [ ] Map has a non-map list alternative.
- [ ] Server state is not duplicated into global UI state.
- [ ] Visual direction matches GTA VI / Vice City brief without copying protected assets.
- [ ] Responsive behavior is verified at representative narrow and wide viewports.

## 4. Integration and end-to-end acceptance

- [ ] Sign-in and sign-out.
- [ ] Create and edit mission.
- [ ] Create mission with no location.
- [ ] Create mission with location and display marker.
- [ ] Complete mission and verify journal + XP transaction.
- [ ] Retry completion and verify no duplicate award.
- [ ] Recurring mission generates a distinct next occurrence.
- [ ] Subtask completion state is isolated per occurrence.
- [ ] Filters agree between map and mission list.
- [ ] Unauthorized user cannot access another owner's records.

## 5. Security and operations gate

- [ ] Secrets are absent from repository and client bundle.
- [ ] Secure cookie attributes and CSRF protections are verified.
- [ ] Authentication throttling is tested.
- [ ] Database backups are configured and restore-tested.
- [ ] Migration and rollback / forward-recovery plan exists.
- [ ] Health checks and logs are useful without leaking sensitive information.
- [ ] HTTPS and security headers are configured.
- [ ] No unresolved Critical or High security finding.
- [ ] Production deployment has explicit owner approval.

## 6. Evidence rules

A check is not passed because a document says it is. Record:
- exact command or manual scenario
- environment and version
- pass/fail result
- relevant commit / PR
- known limitations

Unexecuted checks must remain marked not run.
