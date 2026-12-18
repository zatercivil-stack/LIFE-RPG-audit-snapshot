# Frontend Experience Specification

**Status:** Orchestrator design proposal; visual review pending.  
**Product:** Personal Edition, responsive Web/PWA.  
**Reference:** GTA VI / Vice City / Leonida — original visual identity, no copied Rockstar assets.

## 1. Experience principles

1. The application should read as a personal game interface, not a task-management SaaS.
2. The world map is a primary navigation surface, but mission lists remain equally usable.
3. The next meaningful action must be visually obvious.
4. Dense HUD styling is allowed only where text contrast and hierarchy remain clear.
5. The same design language must work in bright daylight and dark/night contexts.
6. Product semantics must not be invented by visual design. Unresolved game rules remain labeled as proposals.

## 2. Information architecture

Primary navigation:
- **Home / Overview** — character snapshot, active objectives, daily briefing, recent events.
- **Map** — mission and saved-place markers, filters, selected feature details.
- **Missions** — searchable/filterable mission center with Main, Side, Daily, Activities, Challenges.
- **Progress** — XP history, level timeline, achievements when implemented, statistics.
- **Profile** — character presentation and personal settings.

Settings are reachable from the profile / global utility area and include account, appearance, timezone, privacy, and map preferences.

Desktop: persistent compact side rail or top-level navigation plus contextual utility controls.  
Mobile: bottom navigation for the five primary destinations; secondary settings in profile. Avoid hiding mission creation behind multiple nested menus.

## 3. Screen responsibilities

### Home / Overview
- Character identity and current progression summary.
- Active / upcoming mission highlights.
- Daily briefing area (content must not imply a reset policy until approved).
- Recent journal events.
- Quick actions: create mission, open map, view mission center.
- Empty state for a new profile that guides the first mission creation.

### Map
- Full-bleed map canvas with readable overlay HUD.
- Search / filters in a compact panel.
- Marker selection opens a mission/place detail panel.
- On desktop, side detail panel; on mobile, draggable bottom sheet or fixed detail drawer.
- Include a list alternative and explicit tile/API failure state.
- Location prompt only after user action; location denial leaves manual map navigation intact.

### Mission Center
- Segmented views or filters for mission types and life areas.
- Search, sort, status filter, due-date filter.
- Mission rows/cards show title, type, area, state, due info, difficulty presentation, and location indicator when present.
- Search matches mission title, description, and life area.
- Filters combine by life area, mission type, and occurrence status; active includes Available and In Progress.
- Sorting supports newest first, nearest due date, highest XP reward, and title.
- Empty filtered results provide a single action to reset all mission filters.
- Creation action remains prominent.
- Do not invent progress percentages or rewards without authoritative API data.

### Mission Detail
- Mission description and metadata.
- Definition vs current occurrence must be visually distinct for recurring missions.
- Subtasks with clear per-occurrence state.
- Dependency / prerequisite explanation where applicable.
- Optional location preview.
- Primary action changes according to server-provided eligibility and state.
- Completion confirmation should explain the effect before the command; resulting XP comes only from the backend response.

### Progress / Journal
- Chronological event timeline.
- XP transactions and progression changes with clear positive / correction semantics.
- Date-range and life-area filters.
- Statistics are labeled with time range and source semantics.
- No fake counters or locally estimated totals.

### Profile
- Character presentation, level, current XP summary, life-area snapshot.
- Profile editing and avatar selection from controlled local assets.
- No public profile or social features in Personal Edition.

### Settings
- Account / session.
- Timezone and locale.
- Appearance preferences.
- Map preferences and location privacy.
- PWA installation guidance where supported.
- Data export / deletion only when corresponding backend policies exist; do not show inert controls.

## 4. Visual system proposal

### Palette

The palette is a proposal, not a finalized brand specification. Use semantic tokens rather than raw values in components.

| Token | Suggested value | Role |
|---|---|---|
| `surface-night` | `#10151A` | Deep interface base |
| `surface-panel` | `#182229` | Raised dark panels |
| `surface-sand` | `#F3E9D8` | Warm light surface |
| `text-primary-dark` | `#F5F1E8` | Text on dark |
| `text-primary-light` | `#172126` | Text on light |
| `aqua` | `#55D6D0` | Primary tropical accent |
| `coral` | `#FF786E` | Secondary / attention accent |
| `sunset` | `#F3A35C` | Warm highlight |
| `pink` | `#F08AB8` | Editorial accent |
| `success` | `#8DCB8A` | Positive state |
| `warning` | `#E9B85B` | Caution state |
| `danger` | `#E56A66` | Error / destructive state |

Do not place small text directly on saturated photography. Use solid or translucent surfaces with verified contrast. Avoid relying on color alone for mission type or status.

### Typography
- Display: a strong condensed / grotesk display face with a permissive license, e.g. a locally hosted variable font after license verification.
- UI/body: highly legible sans-serif with broad Cyrillic coverage.
- Data / coordinates / IDs: monospaced face used sparingly.
- Verify Russian glyphs, numerals, punctuation, and variable font rendering before selection.
- Do not use fake GTA logos, Rockstar type treatments, or imitation wordmarks.

### Shape and texture
- Compact HUD panels with clear alignment.
- Moderate corner radius; avoid excessive pill-shaped SaaS cards.
- Thin separators, subtle grain only in decorative surfaces.
- Strong photography crops and editorial labels.
- Motion should communicate transitions, selection, and progress; respect reduced-motion preference.

## 5. Component boundaries

Suggested component groups:
- `AppShell`, `PrimaryNavigation`, `UtilityBar`
- `CharacterHeader`, `ProgressionMeter`, `MissionBriefing`
- `MissionList`, `MissionRow`, `MissionTypeLabel`, `MissionStatus`
- `MissionDetailPanel`, `SubtaskList`, `DependencyList`
- `MapCanvas`, `MapFilters`, `MapFeatureMarker`, `MapFeatureSheet`
- `JournalTimeline`, `XpTransactionRow`, `StatisticsPanel`
- `EmptyState`, `ErrorState`, `LoadingSkeleton`, `OfflineNotice`

Components render API state; they do not implement mission rules or XP calculation.

## 6. State ownership

- TanStack Query: authenticated profile, missions, instances, map features, journal, statistics, mutation results.
- Zustand: cross-screen transient UI state only (selected map feature, open panels, temporary map filters if shared).
- Local component state: form drafts, disclosure state, temporary input, modal state.
- URL/search params: shareable or reload-persistent filters where appropriate.
- Never duplicate API-owned mission or XP records into Zustand as a second cache.

## 7. Responsive behavior

### Wide desktop
- Map may occupy the main canvas with persistent contextual panel.
- Mission center supports denser list rows and multi-column metadata.
- Dashboard uses a strong editorial composition, not a uniform grid of identical cards.

### Tablet
- Collapse navigation and reduce simultaneous panels.
- Keep primary actions visible.
- Map detail panel overlays rather than shrinking map below usability.

### Mobile
- Bottom primary navigation.
- Full-width mission rows and large touch targets.
- Map controls remain reachable without covering the selected feature.
- Mission detail uses a bottom sheet / full-screen detail route.
- Forms use single-column layouts and mobile keyboard-safe spacing.

## 8. Required states

Every data-driven screen must define:
- initial loading
- background refresh
- empty first-use
- empty filtered result
- recoverable API error
- offline / stale data
- unauthorized session
- permission denied (map only)
- destructive action confirmation where applicable

Do not show optimistic XP or completion success before the server confirms the transaction. If a completion request times out, reconcile by fetching the authoritative instance and transaction history.

## 9. Accessibility baseline

- Semantic headings and landmarks.
- Keyboard-operable navigation, dialogs, map alternatives, and forms.
- Visible focus indicator.
- Minimum 44px touch targets where practical.
- Contrast target WCAG 2.2 AA for normal text and interactive controls.
- Respect prefers-reduced-motion.
- Announce mutation results and validation errors to assistive technology.
- Provide list alternative for map content.
- Icons require text labels or accessible names.

## 10. Asset strategy

- Use original commissioned/generated environment imagery or properly licensed stock with documented rights.
- Keep imagery replaceable through an asset manifest.
- Do not scrape or embed Rockstar screenshots, logos, characters, maps, or UI.
- Prefer local optimized image assets for core interface; remote image dependencies must have a documented fallback.
- Use abstract original map overlays and user data, not a replica of the GTA VI world map.

## 11. Frontend implementation gate

Before coding:
- Confirm screen hierarchy and navigation.
- Confirm token palette and font license / Cyrillic support.
- Confirm mission and progression API contracts.
- Confirm map provider / style approach.
- Confirm mobile mission and map interaction.
- Resolve owner-facing gameplay choices that affect visible status, progress, and reward messaging.

This specification does not authorize implementation of unresolved gameplay semantics.
