/**
 * LIFE RPG shared domain vocabulary.
 *
 * Draft only. These are conceptual frontend-facing types, not a frozen API schema.
 * Keep synchronized with the approved OpenAPI contract once it exists.
 */

export type MissionType =
  | "main"
  | "side"
  | "daily"
  | "activity"
  | "challenge";

export type MissionStatus =
  | "draft"
  | "available"
  | "in_progress"
  | "completed"
  | "archived"
  | "cancelled";

export type LifeAreaKey =
  | "career"
  | "business"
  | "health"
  | "fitness"
  | "education"
  | "finance"
  | "social"
  | "personal"
  | "entertainment"
  | "home";

export type MissionDifficulty =
  | "trivial"
  | "easy"
  | "medium"
  | "hard"
  | "epic";

/**
 * GeoJSON coordinate order is [longitude, latitude].
 * A mission location is optional.
 */
export interface GeoPoint {
  type: "Point";
  coordinates: [longitude: number, latitude: number];
}

/**
 * Conceptual mission definition. Final required/optional fields
 * depend on the approved mission and recurrence contracts.
 */
export interface MissionDefinition {
  id: string;
  ownerId: string;
  title: string;
  description?: string | null;
  type: MissionType;
  lifeArea: LifeAreaKey;
  difficulty: MissionDifficulty;
  location?: GeoPoint | null;
}

/** A concrete actionable occurrence of a mission. */
export interface MissionInstance {
  id: string;
  missionId: string;
  status: MissionStatus;
  dueAt?: string | null;
}

/** Server-authoritative progression summary. */
export interface ProgressionSummary {
  totalXp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
}
