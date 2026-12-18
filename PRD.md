# LIFE RPG — Product Requirements Document

**Version:** 0.2-draft  
**Status:** Product behavior review required; technical baseline recorded separately  
**Product stage:** Personal Edition  
**Last updated:** 2026-12-14

## 1. Product vision

LIFE RPG turns the user's real life into a persistent personal game experience. The user has a character, a world map, missions, progression, and a record of actions. Real goals and activities become playable objectives rather than entries in a generic productivity list.

The product must be useful for years of personal use. Its architecture should leave a reasonable path to multi-user and commercial editions without building SaaS complexity prematurely.

## 2. Product principles

- The experience is a game first, not a generic SaaS dashboard with XP labels.
- GTA VI is the mandatory visual north star: Vice City, Leonida, contemporary Florida, tropical urban life, cinematic photorealism, modern American pop culture, sunlit coastal scenes, and vivid neon nightlife.
- The product must establish its own visual identity. Do not copy Rockstar logos, protected game assets, characters, maps, screenshots as UI assets, or exact interface compositions.
- Backend rules are authoritative. The frontend never awards XP or decides completion validity.
- A mission definition, recurrence schedule, individual occurrence, completion event, and XP transaction are distinct concepts.
- Every user-owned record must be scoped to its owner.
- Personal Edition must remain deployable and operable as a simple product.

## 3. Target user and platform

**Initial user:** the product owner, using the application personally.  
**Initial platform:** responsive Web / PWA, desktop and mobile browsers.  
**Account model:** closed/private access for the initial edition; public registration is out of scope unless approved.

## 4. Personal Edition scope

### 4.1 Accounts and profile

- Sign-in and sign-out.
- Private account provisioning for initial use.
- Game profile with display name, avatar, level, XP summary, and settings.
- Secure server-managed sessions.
- All personal data isolated by `user_id`.

**Technical baseline:** a locally managed account with a strong password hash and opaque server-side sessions; no paid identity provider or public registration. Initial owner provisioning is an operator-controlled action. A safe account recovery procedure is a production gate and must be documented before deployment.

### 4.2 Life areas

Initial life areas:
- Career
- Business
- Health
- Fitness
- Education
- Finance
- Social
- Personal
- Entertainment
- Home

The initial set should be configurable in presentation and extensible in data. Custom life-area creation is not required for the first usable release; it can be added without changing the mission model.

### 4.3 Mission system

Mission types:
- Main Missions — major goals or long-running objectives.
- Side Missions — supporting or optional objectives.
- Daily Missions — daily recurring objectives.
- Activities — flexible activities that may be logged without a fixed goal structure.
- Challenges — time-bounded or rule-based tests.

Required capabilities:
- Create, view, edit, archive, and filter missions.
- Assign a life area and mission type.
- Optional description, difficulty, due date, and location.
- Subtasks.
- Relationships / chains between missions.
- Completion with server-side validation.
- Recurrence definitions and generated occurrences.
- Completion history.

Approved occurrence states are Available, In Progress, Completed, Cancelled, and Expired. Incomplete occurrences can be cancelled; completed history cannot be reopened through ordinary editing. Activities are journal-first records and grant no automatic XP. The detailed rules are in `contracts/game-rules.md`.

### 4.4 Map and places

- Real-world interactive map.
- Mission markers and saved places.
- Optional geographic location for a mission; missions without a location must work normally.
- Filtering markers by mission type, life area, and approved status.
- Ability to associate a mission with a place.
- Store coordinates using a geographic data model suitable for PostGIS.

MapLibre is the selected rendering library. A production tile/geocoding provider remains unselected and must be evaluated for pricing, licensing, attribution, privacy, rate limits, and terms. Public OSM tile servers must not be assumed to be a production tile service.

Location permission must be optional. The application must remain usable when location access is denied. Continuous background tracking is out of scope.

### 4.5 Progression and game rules

- XP, levels, difficulty, and rewards.
- Progress display on profile and relevant mission views.
- A history of progression changes.
- Backend is the sole authority for XP calculation and award.
- XP operations must be auditable and protected against duplicate processing.
- Corrections / reversals must be represented as explicit ledger entries, not silent edits.

The owner approved hybrid progression: routine actions create visible momentum while major missions and milestones grant larger rewards. Exact XP amounts and level thresholds remain tuning values for playtesting. Inactivity and missed days never remove XP or levels. Corrections use explicit compensating ledger entries.

### 4.6 Journal, history, and statistics

- Activity journal / chronological event history.
- Mission completion and progression history.
- Basic statistics by time period, life area, and mission type.
- Statistics must be derived from authoritative records, not independently maintained counters without reconciliation.

Initial dashboard metrics and date-range defaults will be selected to support the first useful gameplay loop; advanced analytics are deferred.

### 4.7 PWA and responsive experience

- Responsive layouts for desktop and mobile.
- Installable PWA baseline.
- App shell and appropriate icons / metadata.
- Initial offline behavior is read-only for game state: cached shell and previously loaded data may be viewed, but offline completion, XP mutation, and other state-changing commands are not queued or accepted.

## 5. Visual and interaction requirements

### 5.1 Art direction

Mandatory reference direction: Grand Theft Auto VI official materials, especially Vice City / Leonida and contemporary Florida.

Visual characteristics:
- Tropical coastal city atmosphere.
- Cinematic, high-contrast photographic imagery.
- Turquoise, oceanic, coral, warm sunset, and pink accents.
- Bright sunlit scenes balanced with vivid nighttime neon.
- Expressive game HUD and mission panels.
- Modern, confident typography and clear information hierarchy.

Prohibited directions:
- GTA V as the primary reference.
- Generic SaaS dashboard styling.
- Generic cyberpunk styling.
- Direct reuse or imitation of protected Rockstar assets and exact UI.

### 5.2 UX baseline

Core navigation must make these areas immediately accessible:
- Game dashboard / character overview
- World map
- Mission center
- Progress / journal
- Profile and settings

The detailed screen hierarchy, visual tokens, component inventory, typography, and interaction patterns are specified in `docs/architecture/frontend.md`. This specification is a proposal for implementation and will be validated against working screens; it supersedes the earlier requirement to create a separate design specification from scratch.

## 6. Non-functional requirements

- Type-safe frontend and validated API boundaries.
- Database migrations for schema changes.
- Transactional consistency for mission completion and XP awards.
- Authorization checks on every user-owned resource.
- Passwords stored only as strong password hashes.
- Secrets must not be committed to Git.
- Structured application logs without unnecessary sensitive data.
- Automated unit and integration tests for critical game rules.
- Responsive performance suitable for modern mobile and desktop browsers.
- Backup and restore approach documented before production.
- Production deployment changes require explicit owner approval.

Initial engineering targets: mobile-first responsive layouts; no unnecessary third-party tracking; no critical/high security findings at release. Exact performance budgets and backup retention will be set before production.

## 7. Out of scope for Personal Edition

- Public SaaS registration and onboarding.
- Billing, subscriptions, paid tiers, and payment processing.
- AI Game Master and generative mission creation.
- Social feed, public profiles, and multiplayer mechanics.
- Complex economy, inventory, equipment, or combat systems unless later approved.
- Microservices and infrastructure for speculative scale.

## 8. Core user journeys

1. Owner signs in and views their game dashboard.
2. Owner creates a mission, assigns type and life area, and optionally adds subtasks and a map location.
3. Owner views missions as a list and on the map.
4. Owner completes an eligible mission; backend validates it and records the event and XP transaction atomically.
5. Owner views updated level / XP and the event in the journal.
6. A recurring mission produces a distinct occurrence for the next period according to its recurrence rule.
7. Owner reviews basic progress statistics.

The core gameplay baseline was approved on 2026-12-14 and is recorded in `DECISIONS.md` and `docs/product/gameplay-rules-proposal.md`. Remaining implementation gates are tracked in the acceptance matrix and technical status documents.

## 9. Key domain distinctions

- **Mission definition:** reusable objective description and configuration.
- **Mission occurrence / instance:** a concrete scheduled or actionable occurrence.
- **Completion event:** an immutable record that a particular occurrence was completed.
- **XP transaction:** an auditable ledger entry caused by a validated game event.
- **Game event:** a domain fact used to maintain history and derive projections.

## 10. Acceptance criteria for Personal Edition

Personal Edition is not complete until:
- The owner can securely access the private application.
- All core mission types can be created and managed according to their defined behavior.
- Subtasks, mission relationships, and recurrence work with documented edge cases.
- Missions can exist with or without a geographic location.
- Map markers and filters reflect authoritative mission data.
- Mission completion is validated server-side.
- XP and level changes are transactionally consistent, auditable, and duplicate-safe.
- Journal and basic statistics reflect authoritative history.
- The experience is responsive and installable as a PWA.
- Critical backend, frontend, integration, and end-to-end flows have passing tests.
- Deployment, backup, restore, and operational instructions are documented.
- No unresolved critical or high-severity security defects remain.

## 11. Future roadmap

**Product Edition:** AI Game Master, campaigns, richer analytics, achievements, customization, multi-user product capabilities.

**Commercial Edition:** plans, subscriptions, payments, premium features, public launch, and scaling.

No future-edition feature should delay the Personal Edition unless it is required to avoid a fundamental architectural dead end.

## 12. Remaining product tuning

The gameplay baseline was approved by the owner on 2026-12-14 and is binding for implementation. The six approved decisions are recorded in `DECISIONS.md` (D-020 through D-025) and the detailed rules document.

Remaining tuning work:
- Exact XP awards and level curve after playtesting.
- Initial dashboard metrics and statistics date range.
- Achievement definitions and presentation.
- Additional mission relationship UX for explicit prerequisites.

Only meaningful changes to player-facing behavior are escalated. Implementation details remain the responsibility of the Chief Orchestrator.

Map provider, authentication implementation, API shape, schema design, and technical implementation choices are owned by the Chief Orchestrator, subject to cost and production approval gates.
