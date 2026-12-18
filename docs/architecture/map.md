# Map Architecture Specification

**Status:** Orchestrator proposal; provider selection intentionally deferred.

## 1. Responsibilities

Keep these responsibilities separate:
- **Renderer:** MapLibre GL JS renders interactive map layers in the browser.
- **Basemap / tiles:** supplies raster or vector map tiles and styles.
- **Geocoding / search:** converts user-entered place queries to coordinates and vice versa.
- **Spatial database:** PostGIS stores mission and saved-place coordinates and runs spatial queries.
- **Application API:** authorizes access and returns only the current owner's map features.

MapLibre is not a tile provider.

## 2. Initial behavior

- Display missions with locations and saved places.
- Missions without coordinates remain fully usable in list/detail views.
- Filters: mission type, life area, and approved lifecycle status.
- Marker selection opens a mission/place detail surface.
- Map bounds may be sent to the API for viewport queries.
- Location permission is optional; denial must not block map browsing or manual location entry.
- No background or continuous location tracking in Personal Edition by default.

## 3. API read model

A map feature should contain:
- stable feature ID
- feature kind (mission or saved place)
- GeoJSON Point geometry (longitude, latitude)
- display title
- mission type / life area where relevant
- authoritative status
- minimal presentation metadata

Do not return private notes or unrelated profile data in map payloads. Enforce owner scope before spatial filtering.

## 4. Storage

- PostGIS `geography(Point, 4326)` is the default proposal for real-world distance queries.
- Add GiST index.
- Validate longitude and latitude ranges at API boundary.
- Keep optional location association normalized; do not duplicate coordinates across mission and instance unless a deliberate snapshot requirement exists.
- If historical location changes matter, record a snapshot or event explicitly.

## 5. Provider evaluation criteria

No provider is selected. Evaluate candidates on:
1. total cost at expected personal usage and future multi-user usage
2. terms permitting the intended use and caching
3. attribution requirements and visibility
4. vector/raster support and style quality
5. geocoding quotas and rate limits
6. privacy and retention of submitted search queries / coordinates
7. availability, regional coverage, and fallback behavior
8. ability to self-host or migrate without changing domain contracts

Do not use public OpenStreetMap tile servers as an assumed production backend. OpenStreetMap data licensing and tile service operation are separate matters.

## 6. Frontend behavior

- Load map library only on map routes / components to limit initial bundle.
- Keep map viewport, selected marker, and temporary filters in local UI state.
- Keep mission data and API cache in TanStack Query.
- Do not store authoritative mission objects in Zustand.
- Provide list alternative for keyboard and assistive-technology users.
- Provide loading, empty, tile failure, API failure, location-denied, and permission-prompt states.

## 7. Privacy and security

- Do not request geolocation until a user action needs it.
- Explain why location is requested.
- Never log exact coordinates unless operationally necessary.
- Do not send personal location to third-party services without explicit feature behavior and provider review.
- Use HTTPS and provider tokens with domain restrictions where supported.
- Never embed secret server keys in frontend bundles.

## 8. Provider decision gate

Before a provider is configured, document current pricing, terms, attribution, quotas, privacy policy, token restrictions, and expected usage. Provider selection and any paid plan require owner approval.
