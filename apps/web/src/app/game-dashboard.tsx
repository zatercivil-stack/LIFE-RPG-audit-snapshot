"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import MissionMap from "./mission-map";
import { demoApi, isDemoMode } from "../lib/demo-api";
import {
  Activity, ArrowUpRight, BriefcaseBusiness, Building2, CalendarDays, Check, ChevronRight,
  Clapperboard, Compass, Dumbbell, Flame, GraduationCap, HeartPulse, House, LogOut,
  MapPinned, Plus, Shield, Sparkles, Target, Trophy, Users, UserRoundPen, Wallet, X,
} from "lucide-react";

type Player = { id: string; login: string; display_name: string; timezone: string; locale: "ru-RU" | "en-US" };
type Subtask = { id: string; title: string; required: boolean; completed: boolean };
type Mission = {
  id: string;
  definition_id: string;
  definition_archived: boolean;
  definition_version: number;
  definition: { title: string; description: string | null; life_area: string; difficulty: string; requires_all_subtasks: boolean; is_archived: boolean; version: number; location_latitude: number | null; location_longitude: number | null } | null;
  location_latitude: number | null;
  location_longitude: number | null;
  requires_all_subtasks: boolean;
  title: string;
  description: string | null;
  type: "main" | "side" | "daily" | "challenge";
  life_area: string;
  difficulty: string;
  status: "available" | "in_progress" | "completed" | "cancelled" | "expired";
  xp_award: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  local_date: string | null;
  timezone: string;
  due_at: string | null;
  subtasks: Subtask[];
  completion?: { xp_awarded: number; replayed: boolean };
};
type ApiErrorPayload = { detail?: string };
type MissionListResponse = { items: Mission[]; total_count?: number; has_more?: boolean };
type ActivityListResponse = { items: ActivityEntry[]; total_count?: number; has_more?: boolean };

class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiRequestError";
  }
}
type ActivityEntry = { id: string; title: string; life_area: string; note: string | null; duration_minutes: number | null; occurred_at: string; updated_at: string; version: number; deleted_at: string | null };
type XPTransaction = { id: string; amount: number; kind: string; reason: string | null; correction_of_id: string | null; source_event_id: string; created_at: string; remaining_award?: number };
type GameEventEntry = { id:string; type:string; aggregate_id:string; schema_version:number; payload:Record<string,unknown>; occurred_at:string };
type Analytics = { days:number; timezone:string; from:string; to:string; summary:{completed_missions:number;xp_awarded:number;xp_corrections:number;net_xp:number;activities:number;activity_minutes:number;active_missions:number}; daily:Array<{date:string;completed_missions:number;xp_awarded:number;xp_corrections:number;activities:number;activity_minutes:number}>; by_area:Array<{life_area:string;completed_missions:number;xp_awarded:number}>; by_type:Array<{mission_type:string;completed_missions:number}> };
type Achievement = {key:string;title:string;description:string;category:string;metric:string;target:number;progress:number;unlocked:boolean;unlocked_at:string|null};
type GameOverview = { player: { level: number; xp: number; xp_in_level: number; xp_to_next_level: number }; active_missions: number; completed_missions: number };

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const areaLabels: Record<string, string> = { career: "Карьера", business: "Бизнес", health: "Здоровье", fitness: "Фитнес", education: "Образование", finance: "Финансы", social: "Общение", personal: "Личное", entertainment: "Развлечения", home: "Дом" };
const areaLabel = (value: string, locale: "ru-RU" | "en-US" = "ru-RU") => (locale === "en-US" ? ({career:"Career",business:"Business",health:"Health",fitness:"Fitness",education:"Education",finance:"Finance",social:"Social",personal:"Personal",entertainment:"Entertainment",home:"Home"} as Record<string,string>)[value] : areaLabels[value]) ?? value;
const statusLabels: Record<string, string> = { available: "ДОСТУПНА", in_progress: "В ПРОЦЕССЕ", completed: "ВЫПОЛНЕНО", cancelled: "ОТМЕНЕНО", expired: "ИСТЕКЛА" };
const statusLabel = (value: string, locale: "ru-RU" | "en-US" = "ru-RU") => (locale === "en-US" ? ({available:"AVAILABLE",in_progress:"IN PROGRESS",completed:"COMPLETED",cancelled:"CANCELLED",expired:"EXPIRED"} as Record<string,string>)[value] : statusLabels[value]) ?? value;
const difficultyLabels: Record<string, string> = { easy: "ЛЁГКАЯ", normal: "СРЕДНЯЯ", hard: "СЛОЖНАЯ", elite: "ЭЛИТНАЯ" };
const difficultyLabel = (value: string, locale: "ru-RU" | "en-US") => (locale === "en-US" ? ({easy:"EASY",normal:"NORMAL",hard:"HARD",elite:"ELITE"} as Record<string,string>)[value] : difficultyLabels[value]) ?? value;
const areas = [
  { name: "Карьера", key: "career", icon: BriefcaseBusiness },
  { name: "Бизнес", key: "business", icon: Building2 },
  { name: "Здоровье", key: "health", icon: HeartPulse },
  { name: "Фитнес", key: "fitness", icon: Dumbbell },
  { name: "Образование", key: "education", icon: GraduationCap },
  { name: "Финансы", key: "finance", icon: Wallet },
  { name: "Общение", key: "social", icon: Users },
  { name: "Личное", key: "personal", icon: Sparkles },
  { name: "Развлечения", key: "entertainment", icon: Clapperboard },
  { name: "Дом", key: "home", icon: House },
];

function csrfHeaders(): Record<string, string> {
  const item = document.cookie.split("; ").find((part) => part.startsWith("life_rpg_session_csrf="));
  const token = item ? decodeURIComponent(item.split("=").slice(1).join("=")) : "";
  return token ? { "X-CSRF-Token": token } : {};
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (isDemoMode()) return demoApi<T>(path, init);
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorPayload;
    throw new ApiRequestError(body.detail || `Request failed (${response.status})`, response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const eventLabel = (type:string, locale:"ru-RU"|"en-US") => {
  const labels:Record<string,[string,string]> = {
    "mission.created":["Создана миссия","Mission created"],"mission.started":["Миссия начата","Mission started"],"mission.completed":["Миссия выполнена","Mission completed"],"mission.cancelled":["Миссия отменена","Mission cancelled"],"mission.expired":["Ежедневная миссия просрочена","Daily mission expired"],"mission.definition.updated":["Изменены настройки миссии","Mission settings updated"],"mission.definition.archived":["Миссия отправлена в архив","Mission archived"],"activity.created":["Добавлена запись активности","Activity entry added"],"activity.updated":["Изменена запись активности","Activity entry updated"],"activity.deleted":["Удалена запись активности","Activity entry deleted"],"activity.restored":["Восстановлена запись активности","Activity entry restored"],"xp.corrected":["Скорректирован опыт","XP corrected"]
  };
  return labels[type]?.[locale==="en-US"?1:0] ?? type;
};
const eventDetail = (event:GameEventEntry) => {
  const before=event.payload.before as Record<string,unknown>|undefined, after=event.payload.after as Record<string,unknown>|undefined;
  if(before&&after&&typeof before.title==="string"&&typeof after.title==="string"&&before.title!==after.title) return `${before.title} → ${after.title}`;
  if(event.type==="mission.completed"&&typeof event.payload.xp_awarded==="number") return `+${event.payload.xp_awarded} XP`;
  if(event.type==="xp.corrected"&&typeof event.payload.correction_amount==="number") return `${event.payload.correction_amount} XP · ${String(event.payload.reason||"")}`;
  if(event.type==="mission.expired"&&typeof event.payload.local_date==="string") return event.payload.local_date;
  return typeof after?.title==="string"?after.title:"";
};

const typeLabels: Record<Mission["type"], string> = {
  main: "ОСНОВНАЯ МИССИЯ", side: "ПОБОЧНАЯ МИССИЯ", daily: "ЕЖЕДНЕВНАЯ МИССИЯ", challenge: "ИСПЫТАНИЕ",
};

export default function GameDashboard() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [missionTotalCount, setMissionTotalCount] = useState(0);
  const [missionHasMore, setMissionHasMore] = useState(false);
  const [missionLoadingMore, setMissionLoadingMore] = useState(false);
  const [overview, setOverview] = useState<GameOverview | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [achievementCount, setAchievementCount] = useState(0);
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30 | 90>(() => {
    if (typeof window === "undefined") return 30;
    const stored = window.localStorage.getItem("life-rpg-analytics-days");
    return stored === "7" || stored === "90" ? Number(stored) as 7 | 90 : 30;
  });
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [activityTotalCount, setActivityTotalCount] = useState(0);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const [activityLoadingMore, setActivityLoadingMore] = useState(false);
  const [deletedActivities, setDeletedActivities] = useState<ActivityEntry[]>([]);
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [editActivityTitle, setEditActivityTitle] = useState("");
  const [editActivityArea, setEditActivityArea] = useState("personal");
  const [editActivityNote, setEditActivityNote] = useState("");
  const [editActivityDuration, setEditActivityDuration] = useState("");
  const [xpTransactions, setXpTransactions] = useState<XPTransaction[]>([]);
  const [gameEvents, setGameEvents] = useState<GameEventEntry[]>([]);
  const [correctionTarget, setCorrectionTarget] = useState<string | null>(null);
  const [correctionAmount, setCorrectionAmount] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionIdempotencyKey, setCorrectionIdempotencyKey] = useState("");
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editLifeArea, setEditLifeArea] = useState("personal");
  const [editDifficulty, setEditDifficulty] = useState("normal");
  const [editRequiresAll, setEditRequiresAll] = useState(false);
  const [editLatitude, setEditLatitude] = useState("");
  const [editLongitude, setEditLongitude] = useState("");
  const [missionLatitude, setMissionLatitude] = useState("");
  const [missionLongitude, setMissionLongitude] = useState("");
  const [mapFeatures, setMapFeatures] = useState<Array<{ id: string; geometry: { coordinates: [number, number] }; properties: { title: string; mission_type: string; status: string; life_area: string } }>>([]);
  const [mapOpen, setMapOpen] = useState(false);
  const [selectedAreaFilter, setSelectedAreaFilter] = useState<string | null>(null);
  const [missionSearch, setMissionSearch] = useState("");
  const [missionTypeFilter, setMissionTypeFilter] = useState<"all" | Mission["type"]>("all");
  const [missionStatusFilter, setMissionStatusFilter] = useState<"all" | "active" | "completed" | "cancelled" | "expired">("all");
  const [missionSort, setMissionSort] = useState<"recent" | "xp" | "title" | "due">("recent");
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileTimezone, setProfileTimezone] = useState("");
  const [profileLocale, setProfileLocale] = useState<"ru-RU" | "en-US">("ru-RU");
  const [activityTitle, setActivityTitle] = useState("");
  const [activityArea, setActivityArea] = useState("personal");
  const [activityNote, setActivityNote] = useState("");
  const [activityDuration, setActivityDuration] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "bootstrap">("login");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("Игрок");
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Moscow");
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [lifeArea, setLifeArea] = useState("personal");
  const [missionType, setMissionType] = useState<Mission["type"]>("side");
  const [missionDifficulty, setMissionDifficulty] = useState("normal");
  const [requiresAll, setRequiresAll] = useState(false);
  const [subtaskText, setSubtaskText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [initialLoadError, setInitialLoadError] = useState("");
  const [dataLoadWarning, setDataLoadWarning] = useState<string[]>([]);
  const refreshSequenceRef = useRef(0);
  const missionCompletionKeysRef = useRef(new Map<string, string>());

  const refresh = useCallback(async () => {
    // Several actions can trigger refresh concurrently. Only the newest snapshot
    // is allowed to update the dashboard, otherwise a slow response can roll
    // the UI back to stale mission, journal, or profile data.
    const sequence = ++refreshSequenceRef.current;
    // A refresh supersedes in-flight pagination; release its loading state as
    // the old page response will now be ignored by the sequence guard.
    setMissionLoadingMore(false);
    setActivityLoadingMore(false);
    const current = await api<Player>("/api/v1/auth/me");
    if (sequence !== refreshSequenceRef.current) return;
    setPlayer(current);
    setInitialLoadError("");
    document.documentElement.lang = current.locale === "en-US" ? "en" : "ru";

    // A failed secondary endpoint must not turn a valid session into a fake sign-in screen.
    const [result, summary, analyticsData, achievementData, journal, ledger, eventHistory, deletedJournal, mapData] = await Promise.allSettled([
      api<MissionListResponse>("/api/v1/missions?limit=100&offset=0"),
      api<GameOverview>("/api/v1/game/overview"),
      api<Analytics>(`/api/v1/game/analytics?days=${analyticsDays}`),
      api<{items:Achievement[];unlocked_count:number}>("/api/v1/game/achievements"),
      api<ActivityListResponse>("/api/v1/activities?limit=100&offset=0"),
      api<{ items: XPTransaction[] }>("/api/v1/game/xp-transactions"),
      api<{ items: GameEventEntry[] }>("/api/v1/game/events?limit=100&offset=0"),
      api<{ items: ActivityEntry[] }>("/api/v1/activities/deleted"),
      api<{ features: Array<{ id: string; geometry: { coordinates: [number, number] }; properties: { title: string; mission_type: string; status: string; life_area: string } }> }>("/api/v1/map/features"),
    ]);
    if (sequence !== refreshSequenceRef.current) return;
    const failures: string[] = [];
    if (result.status === "fulfilled") { setMissions(result.value.items); setMissionTotalCount(result.value.total_count ?? result.value.items.length); setMissionHasMore(result.value.has_more ?? false); }
    else failures.push(current.locale === "en-US" ? "missions" : "миссии");
    if (summary.status === "fulfilled") setOverview(summary.value);
    else failures.push(current.locale === "en-US" ? "progress" : "прогресс");
    if (analyticsData.status === "fulfilled") setAnalytics(analyticsData.value);
    else failures.push(current.locale === "en-US" ? "analytics" : "статистика");
    if (achievementData.status === "fulfilled") {
      setAchievements(achievementData.value.items ?? []);
      setAchievementCount(achievementData.value.unlocked_count ?? 0);
    } else failures.push(current.locale === "en-US" ? "achievements" : "достижения");
    if (journal.status === "fulfilled") { setActivities(journal.value.items); setActivityTotalCount(journal.value.total_count ?? journal.value.items.length); setActivityHasMore(journal.value.has_more ?? false); }
    else failures.push(current.locale === "en-US" ? "journal" : "журнал");
    if (ledger.status === "fulfilled") setXpTransactions(ledger.value.items);
    else failures.push(current.locale === "en-US" ? "XP history" : "история опыта");
    if (eventHistory.status === "fulfilled") setGameEvents(eventHistory.value.items ?? []);
    else failures.push(current.locale === "en-US" ? "event history" : "история действий");
    if (deletedJournal.status === "fulfilled") setDeletedActivities(deletedJournal.value.items);
    else failures.push(current.locale === "en-US" ? "deleted entries" : "удалённые записи");
    if (mapData.status === "fulfilled") setMapFeatures(mapData.value.features);
    else failures.push(current.locale === "en-US" ? "map" : "карта");
    setDataLoadWarning(failures);
  }, [analyticsDays]);

  async function loadMoreMissions() {
    if (missionLoadingMore || !missionHasMore) return;
    const requestSequence = refreshSequenceRef.current;
    const offset = missions.length;
    setMissionLoadingMore(true);
    setError("");
    try {
      const page = await api<MissionListResponse>(`/api/v1/missions?limit=100&offset=${offset}`);
      // Ignore pages requested for a previous dashboard snapshot or session.
      if (requestSequence !== refreshSequenceRef.current) return;
      setMissions((current) => {
        const existing = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !existing.has(item.id))];
      });
      setMissionTotalCount(page.total_count ?? missionTotalCount);
      setMissionHasMore(page.has_more ?? false);
    } catch (reason) {
      if (requestSequence === refreshSequenceRef.current) {
        setError(reason instanceof Error ? reason.message : tx("Не удалось загрузить следующие миссии", "Could not load more missions"));
      }
    } finally {
      if (requestSequence === refreshSequenceRef.current) setMissionLoadingMore(false);
    }
  }

  async function loadMoreActivities() {
    if (activityLoadingMore || !activityHasMore) return;
    const requestSequence = refreshSequenceRef.current;
    const offset = activities.length;
    setActivityLoadingMore(true);
    setError("");
    try {
      const page = await api<ActivityListResponse>(`/api/v1/activities?limit=100&offset=${offset}`);
      // A late response must never repopulate another session's journal.
      if (requestSequence !== refreshSequenceRef.current) return;
      setActivities((current) => {
        const existing = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !existing.has(item.id))];
      });
      setActivityTotalCount(page.total_count ?? activityTotalCount);
      setActivityHasMore(page.has_more ?? false);
    } catch (reason) {
      if (requestSequence === refreshSequenceRef.current) {
        setError(reason instanceof Error ? reason.message : tx("Не удалось загрузить следующие записи", "Could not load more journal entries"));
      }
    } finally {
      if (requestSequence === refreshSequenceRef.current) setActivityLoadingMore(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const expectedSequence = refreshSequenceRef.current + 1;
    void Promise.resolve()
      .then(refresh)
      .catch((reason) => {
        if (!cancelled && expectedSequence === refreshSequenceRef.current) {
          setPlayer(null);
          if (reason instanceof ApiRequestError && reason.status === 401) {
            setInitialLoadError("");
          } else {
            setInitialLoadError(reason instanceof Error ? reason.message : "Не удалось подключиться к серверу.");
          }
        }
      })
      .finally(() => {
        if (!cancelled && expectedSequence === refreshSequenceRef.current) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const activeMissions = useMemo(
    () => missions.filter((mission) => mission.status === "available" || mission.status === "in_progress"),
    [missions],
  );
  const visibleMissions = useMemo(() => {
    const query = missionSearch.trim().toLocaleLowerCase(player?.locale || "ru-RU");
    const filtered = missions.filter((mission) => {
      const matchesArea = !selectedAreaFilter || mission.life_area === selectedAreaFilter;
      const matchesType = missionTypeFilter === "all" || mission.type === missionTypeFilter;
      const matchesStatus = missionStatusFilter === "all" ||
        (missionStatusFilter === "active" ? mission.status === "available" || mission.status === "in_progress" : mission.status === missionStatusFilter);
      const searchable = `${mission.title} ${mission.description || ""} ${areaLabel(mission.life_area, player?.locale || "ru-RU")}`.toLocaleLowerCase(player?.locale || "ru-RU");
      return matchesArea && matchesType && matchesStatus && (!query || searchable.includes(query));
    });
    return filtered.sort((a, b) => {
      if (missionSort === "xp") return b.xp_award - a.xp_award || a.title.localeCompare(b.title, player?.locale || "ru-RU");
      if (missionSort === "title") return a.title.localeCompare(b.title, player?.locale || "ru-RU");
      if (missionSort === "due") return (a.due_at ? Date.parse(a.due_at) : Number.MAX_SAFE_INTEGER) - (b.due_at ? Date.parse(b.due_at) : Number.MAX_SAFE_INTEGER);
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });
  }, [missions, selectedAreaFilter, missionSearch, missionTypeFilter, missionStatusFilter, missionSort, player?.locale]);
  const isEnglish = player?.locale === "en-US";
  const tx = (ru: string, en: string) => isEnglish ? en : ru;
  const missionTypeLabel = (value: Mission["type"]) => isEnglish ? ({ main: "MAIN MISSION", side: "SIDE MISSION", daily: "DAILY MISSION", challenge: "CHALLENGE" } as Record<Mission["type"], string>)[value] : typeLabels[value];
  const achievementTranslations: Record<string, { title: string; description: string }> = {
    first_mission: { title: "First Step", description: "Complete your first mission." },
    missions_5: { title: "Getting Into It", description: "Complete 5 missions." },
    missions_10: { title: "Going the Distance", description: "Complete 10 missions." },
    missions_25: { title: "Consistency", description: "Complete 25 missions." },
    xp_100: { title: "First Hundred", description: "Earn 100 XP." },
    xp_500: { title: "Building Momentum", description: "Earn 500 XP." },
    xp_1000: { title: "A Thousand XP", description: "Earn 1,000 XP." },
    areas_3: { title: "Broad Horizons", description: "Complete missions in 3 life areas." },
    areas_5: { title: "Balance", description: "Complete missions in 5 life areas." },
    first_activity: { title: "Life in Motion", description: "Add your first journal entry." },
    activities_10: { title: "Chronicle", description: "Add 10 journal entries." },
  };
  const totalXp = overview?.player.xp ?? 0;
  const level = overview?.player.level ?? 1;
  const levelProgress = overview?.player.xp_in_level ?? 0;
  const maxDailyXp = Math.max(1, ...(analytics?.daily.map((day) => day.xp_awarded) ?? [1]));
  

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice(""); setInitialLoadError("");
    try {
      if (authMode === "bootstrap") {
        await api("/api/v1/auth/bootstrap", {
          method: "POST",
          headers: { "X-Bootstrap-Token": bootstrapToken },
          body: JSON.stringify({ login, password, display_name: displayName, timezone }),
        });
        setNotice(tx("Личный аккаунт создан.","Personal account created."));
      } else {
        await api("/api/v1/auth/login", {
          method: "POST",
          body: JSON.stringify({ login, password }),
        });
      }
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось выполнить вход","Could not sign in"));
    } finally { setBusy(false); }
  }

  function openProfile() {
    setProfileName(player?.display_name || "");
    setProfileTimezone(player?.timezone || "UTC");
    setProfileLocale(player?.locale || "ru-RU");
    setProfileOpen(true);
    setError("");
    setNotice("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      await api<Player>("/api/v1/auth/me", {
        method: "PATCH",
        headers: csrfHeaders(),
        body: JSON.stringify({ display_name: profileName, timezone: profileTimezone, locale: profileLocale }),
      });
      setProfileOpen(false);
      setNotice(tx("Игровой профиль обновлён.","Player profile updated."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tx("Не удалось сохранить профиль","Could not save profile"));
    } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setError("");
    try {
      await api("/api/v1/auth/logout", { method: "POST", headers: csrfHeaders() });
      // Invalidate any in-flight dashboard refresh so a late response cannot
      // repopulate the signed-out screen with the previous player's data.
      refreshSequenceRef.current += 1;
      missionCompletionKeysRef.current.clear();
      setPlayer(null);
      setMissions([]); setMissionTotalCount(0); setMissionHasMore(false); setMissionLoadingMore(false);
      setOverview(null); setAnalytics(null); setAchievements([]); setAchievementCount(0);
      setActivities([]); setActivityTotalCount(0); setActivityHasMore(false); setActivityLoadingMore(false);
      setDeletedActivities([]); setXpTransactions([]); setGameEvents([]); setMapFeatures([]);
      setCorrectionTarget(null); setEditingMissionId(null); setEditingActivityId(null);
      setProfileOpen(false); setShowCreate(false);
      setDataLoadWarning([]); setInitialLoadError(""); setNotice(""); setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tx("Не удалось выйти из аккаунта","Could not log out"));
    } finally { setBusy(false); }
  }

  async function createMission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      setError(tx("Укажи название миссии.","Enter a mission title."));
      return;
    }
    if ((missionLatitude === "") !== (missionLongitude === "")) {
      setError(tx("Для отметки на карте укажи и широту, и долготу.","Enter both latitude and longitude to set a map location."));
      return;
    }
    setBusy(true); setError(""); setNotice("");
    const subtasks = subtaskText.split("\n").map((item) => item.trim()).filter(Boolean).map((item) => ({ title: item, required: requiresAll }));
    try {
      await api<Mission>("/api/v1/missions", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          title: normalizedTitle, description: description.trim() || null, mission_type: missionType,
          life_area: lifeArea, difficulty: missionDifficulty, requires_all_subtasks: requiresAll, subtasks,
          location_latitude: missionLatitude === "" ? null : Number(missionLatitude),
          location_longitude: missionLongitude === "" ? null : Number(missionLongitude),
        }),
      });
      setTitle(""); setDescription(""); setSubtaskText(""); setRequiresAll(false); setMissionDifficulty("normal"); setMissionLatitude(""); setMissionLongitude("");
      setShowCreate(false); setNotice(tx("Миссия добавлена в ваш мир.","Mission added to your world."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось создать миссию","Could not create mission"));
    } finally { setBusy(false); }
  }

  async function submitCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!correctionTarget) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api<XPTransaction>(`/api/v1/game/xp-transactions/${correctionTarget}/corrections`, {
        method: "POST",
        headers: { ...csrfHeaders(), "Idempotency-Key": correctionIdempotencyKey },
        body: JSON.stringify({ amount: Number(correctionAmount), reason: correctionReason }),
      });
      setCorrectionTarget(null); setCorrectionAmount(""); setCorrectionReason(""); setCorrectionIdempotencyKey("");
      setNotice(tx("Корректировка опыта сохранена. Исходная запись не изменена.","XP correction saved. The original entry remains unchanged."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tx("Не удалось скорректировать опыт","Could not correct XP"));
    } finally { setBusy(false); }
  }

  const remainingAward = (transaction: XPTransaction) => transaction.remaining_award ?? transaction.amount;

  function beginMissionEdit(mission: Mission) {
    if (!mission.definition) return;
    setEditingMissionId(mission.id);
    setEditTitle(mission.definition.title);
    setEditDescription(mission.definition.description || "");
    setEditLifeArea(mission.definition.life_area);
    setEditDifficulty(mission.definition.difficulty);
    setEditRequiresAll(mission.definition.requires_all_subtasks);
    setEditLatitude(mission.definition.location_latitude === null ? "" : String(mission.definition.location_latitude));
    setEditLongitude(mission.definition.location_longitude === null ? "" : String(mission.definition.location_longitude));
  }

  async function saveMissionDefinition(event: FormEvent<HTMLFormElement>, mission: Mission) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/v1/missions/definitions/${mission.definition_id}`, {
        method: "PATCH",
        headers: csrfHeaders(),
        body: JSON.stringify({
          title: editTitle,
          description: editDescription || null,
          life_area: editLifeArea,
          difficulty: editDifficulty,
          requires_all_subtasks: editRequiresAll,
          location_latitude: editLatitude === "" ? null : Number(editLatitude),
          location_longitude: editLongitude === "" ? null : Number(editLongitude),
        }),
      });
      setEditingMissionId(null);
      setNotice(mission.type === "daily"
        ? tx("Изменения сохранены. Новая версия будет применена к следующей ежедневной миссии.","Changes saved. The new version will apply to the next daily mission.")
        : tx("Изменения сохранены. История и текущие подзадачи не изменены.","Changes saved. History and current subtasks remain unchanged."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tx("Не удалось обновить миссию","Could not update mission"));
    } finally { setBusy(false); }
  }

  async function archiveMissionDefinition(mission: Mission) {
    if (!window.confirm(tx("Архивировать эту миссию? Активные задания сохранятся, новые ежедневные задания создаваться не будут.","Archive this mission? Active tasks will remain, but no new daily tasks will be created."))) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/v1/missions/definitions/${mission.definition_id}/archive`, {
        method: "POST",
        headers: csrfHeaders(),
      });
      setNotice(tx("Миссия отправлена в архив. История сохранена.","Mission archived. History preserved."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось архивировать миссию","Could not archive mission"));
    } finally { setBusy(false); }
  }

  function beginActivityEdit(item: ActivityEntry) {
    setEditingActivityId(item.id);
    setEditActivityTitle(item.title);
    setEditActivityArea(item.life_area);
    setEditActivityNote(item.note || "");
    setEditActivityDuration(item.duration_minutes === null ? "" : String(item.duration_minutes));
  }

  async function saveActivity(event: FormEvent<HTMLFormElement>, item: ActivityEntry) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/v1/activities/${item.id}`, {
        method: "PATCH",
        headers: csrfHeaders(),
        body: JSON.stringify({
          title: editActivityTitle,
          life_area: editActivityArea,
          note: editActivityNote || null,
          duration_minutes: editActivityDuration ? Number(editActivityDuration) : null,
        }),
      });
      setEditingActivityId(null);
      setNotice(tx("Запись журнала обновлена. Предыдущие значения сохранены в истории изменений.","Journal entry updated. Previous values are preserved in change history."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось обновить запись","Could not update entry"));
    } finally { setBusy(false); }
  }

  async function deleteActivity(item: ActivityEntry) {
    if (!window.confirm(tx("Переместить запись в недавно удалённые? Её можно будет восстановить.","Move this entry to Recently deleted? You can restore it later."))) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/v1/activities/${item.id}`, {
        method: "DELETE",
        headers: csrfHeaders(),
      });
      setNotice(tx("Запись перемещена в недавно удалённые. Она не удалена окончательно.","Entry moved to Recently deleted. It has not been permanently deleted."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось удалить запись","Could not delete entry"));
    } finally { setBusy(false); }
  }

  async function restoreActivity(item: ActivityEntry) {
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/v1/activities/${item.id}/restore`, {
        method: "POST",
        headers: csrfHeaders(),
      });
      setNotice(tx("Запись восстановлена.","Entry restored."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось восстановить запись","Could not restore entry"));
    } finally { setBusy(false); }
  }

  async function createActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      await api<ActivityEntry>("/api/v1/activities", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          title: activityTitle,
          life_area: activityArea,
          note: activityNote || null,
          duration_minutes: activityDuration ? Number(activityDuration) : null,
        }),
      });
      setActivityTitle(""); setActivityNote(""); setActivityDuration("");
      setNotice(tx("Запись добавлена в журнал. Опыт за неё не начисляется.","Entry added to journal. No XP is awarded for journal entries."));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось сохранить запись","Could not save entry"));
    } finally { setBusy(false); }
  }

  async function missionAction(mission: Mission, action: "start" | "complete" | "cancel", subtaskId?: string) {
    setBusy(true); setError(""); setNotice("");
    const suffix = subtaskId
      ? `/${mission.id}/subtasks/${subtaskId}/complete`
      : `/${mission.id}/${action}`;
    const completionKey = action === "complete" && !subtaskId
      ? missionCompletionKeysRef.current.get(mission.id) || crypto.randomUUID()
      : null;
    if (completionKey) missionCompletionKeysRef.current.set(mission.id, completionKey);
    try {
      await api(`/api/v1/missions${suffix}`, {
        method: "POST",
        headers: {
          ...csrfHeaders(),
          ...(completionKey ? { "Idempotency-Key": completionKey } : {}),
        },
      });
      if (completionKey) missionCompletionKeysRef.current.delete(mission.id);
      if (action === "complete" && !subtaskId) setNotice(`${tx("Миссия выполнена.","Mission completed.")} +${mission.xp_award} XP`);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message  : tx("Не удалось выполнить действие с миссией","Could not perform mission action"));
    } finally { setBusy(false); }
  }

  if (loading) return <main className="auth-screen"><div className="auth-card"><span className="brand-mark">L</span><p>{tx("ЗАГРУЖАЕМ ВАШ МИР…","LOADING YOUR WORLD…")}</p></div></main>;

  if (!player && initialLoadError) return (
    <main className="auth-screen">
      <section className="auth-card" role="alert">
        <a className="brand auth-brand" href="#"><span className="brand-mark">L</span><span>LIFE<span className="brand-light">RPG</span><small>PERSONAL EDITION</small></span></a>
        <div className="eyebrow muted">СВЯЗЬ С ИГРОВЫМ МИРОМ</div>
        <h1>Не удалось загрузить профиль.</h1>
        <p className="auth-intro">Сервер не ответил или временно недоступен. Это не означает, что вы вышли из аккаунта.</p>
        <p className="form-error">{initialLoadError}</p>
        <button className="primary-button auth-submit" type="button" onClick={() => {
          setLoading(true);
          setInitialLoadError("");
          void refresh().catch((reason) => {
            if (reason instanceof ApiRequestError && reason.status === 401) {
              setInitialLoadError("");
            } else {
              setInitialLoadError(reason instanceof Error ? reason.message : "Не удалось подключиться к серверу.");
            }
          }).finally(() => setLoading(false));
        }}>ПОВТОРИТЬ ПОДКЛЮЧЕНИЕ <ArrowUpRight size={16}/></button>
      </section>
    </main>
  );

  if (!player) return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={submitAuth}>
        <a className="brand auth-brand" href="#"><span className="brand-mark">L</span><span>LIFE<span className="brand-light">RPG</span><small>{tx("ЛИЧНОЕ ИЗДАНИЕ","PERSONAL EDITION")}</small></span></a>
        <div className="eyebrow muted">{tx("ДОСТУП К ЛИЧНОМУ МИРУ","ACCESS TO YOUR WORLD")}</div>
        <h1>{authMode === "login" ? tx("С возвращением.","Welcome back.") : tx("Создать игровой профиль.","Create your player profile.")}</h1>
        <p className="auth-intro">{tx("Ваш мир доступен только вам. Войдите, чтобы продолжить свою историю.","Your world is private. Sign in to continue your story.")}</p>
        <label>{tx("ЛОГИН","LOGIN")}<input required minLength={3} maxLength={190} autoComplete="username" value={login} onChange={(event) => setLogin(event.target.value)} /></label>
        <label>{tx("ПАРОЛЬ","PASSWORD")}<input required minLength={12} maxLength={256} type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {authMode === "bootstrap" && <>
          <label>{tx("ИМЯ ИГРОКА","PLAYER NAME")}<input required maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
          <label>{tx("ЧАСОВОЙ ПОЯС","TIME ZONE")}<input required maxLength={64} value={timezone} onChange={(event) => setTimezone(event.target.value)} /></label>
          <button className="timezone-detect" type="button" onClick={() => setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}>{tx("ИСПОЛЬЗОВАТЬ ЧАСОВОЙ ПОЯС БРАУЗЕРА","USE BROWSER TIME ZONE")}</button>
          <label>{tx("ОДНОРАЗОВЫЙ КОД НАСТРОЙКИ","ONE-TIME SETUP CODE")}<input required type="password" value={bootstrapToken} onChange={(event) => setBootstrapToken(event.target.value)} /></label>
        </>}
        {error && <p className="form-error">{error}</p>}
        {notice && <p className="form-notice">{notice}</p>}
        <button className="primary-button auth-submit" disabled={busy}>{busy ? tx("ПОДОЖДИТЕ…","PLEASE WAIT…") : authMode === "login" ? tx("ВОЙТИ В СВОЙ МИР","ENTER YOUR WORLD") : tx("СОЗДАТЬ ЛИЧНЫЙ АККАУНТ","CREATE PERSONAL ACCOUNT")} <ArrowUpRight size={16}/></button>
        <button className="auth-switch" type="button" onClick={() => { setAuthMode(authMode === "login" ? "bootstrap" : "login"); setError(""); }}>
          {authMode === "login" ? tx("Первый запуск? Создать аккаунт владельца","First time here? Create the owner account") : tx("Уже есть аккаунт? Войти","Already have an account? Sign in")}
        </button>
        <small className="auth-foot">API: {API_BASE} · {tx("Первичная настройка доступна, пока на сервере нет владельца.","Initial setup is available until an owner account exists on the server.")}</small>
      </form>
    </main>
  );

  return (
    <main className="game-shell">
      {mapOpen && <MissionMap features={mapFeatures} onClose={() => setMapOpen(false)} locale={player.locale} />}
      <aside className="sidebar">
        <a className="brand" href="#"><span className="brand-mark">L</span><span>LIFE<span className="brand-light">RPG</span><small>{tx("ЛИЧНОЕ ИЗДАНИЕ","PERSONAL EDITION")}</small></span></a>
        <div className="side-label">{tx("ВАШ МИР","YOUR WORLD")}</div>
        <nav className="side-nav">
          <a className="active" href="#"><Compass size={18}/> {tx("Обзор","Overview")} <span>01</span></a>
          <a href="#missions"><Target size={18}/> {tx("Миссии","Missions")} <span>02</span></a>
          <a href="#map"><MapPinned size={18}/> {tx("Карта мира","World map")} <span>03</span></a>
          <a href="#progress"><Trophy size={18}/> {tx("Прогресс","Progress")} <span>04</span></a>
          <a href="#journal"><CalendarDays size={18}/> {tx("Журнал","Journal")} <span>05</span></a>
        </nav>
        <div className="sidebar-bottom">
          <div className="weather"><span className="sun-icon">☼</span><div><b>{tx("АТМОСФЕРА ВАЙС-СИТИ","VICE CITY ATMOSPHERE")}</b><small>{tx("СОЗДАЙ СВОЮ ИСТОРИЮ","CREATE YOUR STORY")}</small></div></div>
          <div className="profile-mini"><div className="avatar">{player.display_name.slice(0, 1).toUpperCase()}</div><div className="profile-mini-copy"><b>{player.display_name.toUpperCase()}</b><small>{tx("УРОВЕНЬ","LEVEL")} {String(level).padStart(2, "0")} · {level === 1 ? tx("НОВИЧОК","ROOKIE") : tx("НА ПОДЪЁМЕ","RISING")}</small></div><button className="icon-button" onClick={openProfile} disabled={busy} aria-label={tx("Настройки профиля","Profile settings")}><UserRoundPen size={15}/></button><button className="icon-button" onClick={logout} disabled={busy} aria-label={tx("Выйти","Log out")}><LogOut size={15}/></button></div>
        </div>
      </aside>

      <section className="main-content">
        <header className="topbar"><div className="breadcrumb">{tx("ЛЕОНИДА","LEONIDA")} <span>/</span> {tx("ЛИЧНАЯ ПАНЕЛЬ","PLAYER DASHBOARD")}</div><div className="top-actions"><span className="live-dot"/> <span className="session-label">{tx("ЛИЧНАЯ СЕССИЯ","PERSONAL SESSION")}</span> <span className="top-divider"/> <span className="date">{player.timezone}</span><button type="button" className="mobile-account-action" onClick={openProfile} disabled={busy} aria-label={tx("Настройки профиля","Profile settings")} title={tx("Настройки профиля","Profile settings")}><UserRoundPen size={16}/></button><button type="button" className="mobile-account-action" onClick={logout} disabled={busy} aria-label={tx("Выйти из аккаунта","Log out")} title={tx("Выйти из аккаунта","Log out")}><LogOut size={16}/></button></div></header>
        <section className="hero">
          <div className="hero-image"/><div className="hero-overlay"/>
          <div className="hero-copy"><div className="eyebrow"><span/> {tx("ТВОЯ ИСТОРИЯ НАЧИНАЕТСЯ ЗДЕСЬ","YOUR STORY STARTS HERE")}</div><h1>{tx("ДЕЙСТВУЙ","MAKE IT")}<br/><em>{tx("ПО-СВОЕМУ.","YOUR OWN WAY.")}</em></h1><p>{tx("Твоя жизнь — это карта. Твои цели — миссии.","Your life is the map. Your goals are missions.")}<br/>{tx("Каждый шаг открывает новую главу.","Every step opens a new chapter.")}</p><a className="hero-cta" href="#missions">{tx("ВОЙТИ В СВОЙ МИР","ENTER YOUR WORLD")} <ArrowUpRight size={16}/></a></div>
          <div className="hero-stamp"><span>{tx("ЛЕОНИДА","LEONIDA")}</span><b>{String(level).padStart(2, "0")}</b><small>{tx("ЛИЧНОЕ СОХРАНЕНИЕ","PERSONAL SAVE")}</small></div>
          <div className="hero-caption">{tx("ПРИБРЕЖНЫЙ РАЙОН · ТВОЙ МИР","COASTAL DISTRICT · YOUR WORLD")}</div>
        </section>

        <section className="welcome-row"><div><div className="eyebrow muted">{tx("ОБЗОР ИГРОКА","PLAYER OVERVIEW")}</div><h2>{tx("С возвращением, ","Welcome back, ")}<span>{player.display_name}.</span></h2><p>{tx("Шаг за шагом. Создавай движение.","One step at a time. Keep moving.")}</p></div><button className="primary-button" onClick={() => setShowCreate(!showCreate)}><Plus size={17}/> {tx("НОВАЯ МИССИЯ","NEW MISSION")}</button></section>
        {error && <div className="dashboard-alert error-alert">{isEnglish ? ({ "Сначала выполни обязательные подзадачи.": "Complete the required subtasks first.", "Укажи имя игрока.": "Enter a player name.", "Укажи корректный часовой пояс.": "Enter a valid time zone.", "Не удалось обновить миссию": "Could not update mission", "Не удалось выйти из аккаунта": "Could not log out" } as Record<string,string>)[error] ?? error : error}<button onClick={() => setError("")}><X size={14}/></button></div>}
        {notice && <div className="dashboard-alert notice-alert">{notice}<button onClick={() => setNotice("")}><X size={14}/></button></div>}
        {dataLoadWarning.length > 0 && <div className="dashboard-alert warning-alert" role="status">
          <span>{tx("Часть данных не загрузилась: ","Some data could not be loaded: ")}{dataLoadWarning.join(", ")}.</span>
          <button type="button" onClick={() => { void refresh().catch(() => setDataLoadWarning([tx("профиль","profile")])); }}>{tx("ПОВТОРИТЬ","RETRY")}</button>
        </div>}

        {profileOpen && <form className="create-panel profile-edit-panel" onSubmit={saveProfile}>
          <div className="panel-heading"><div><div className="eyebrow muted">{tx("ЛИЧНЫЕ ДАННЫЕ","PERSONAL DETAILS")}</div><h2>{tx("Игровой профиль","Player profile")}</h2></div><button className="icon-button" type="button" onClick={() => setProfileOpen(false)} aria-label={tx("Закрыть настройки профиля","Close profile settings")}><X size={17}/></button></div>
          <div className="create-fields">
            <label>{tx("ИМЯ ИГРОКА","PLAYER NAME")}<input required minLength={1} maxLength={80} value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
            <label>{tx("ЧАСОВОЙ ПОЯС","TIME ZONE")}<input required maxLength={64} value={profileTimezone} onChange={(event) => setProfileTimezone(event.target.value)} placeholder="Europe/Moscow" /></label>
            <label>{tx("ЯЗЫК ИНТЕРФЕЙСА","INTERFACE LANGUAGE")}<select value={profileLocale} onChange={(event) => setProfileLocale(event.target.value as "ru-RU" | "en-US")}><option value="ru-RU">Русский</option><option value="en-US">English</option></select></label>
            <button className="timezone-detect" type="button" onClick={() => setProfileTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}>{tx("ОПРЕДЕЛИТЬ ПО ЧАСОВОМУ ПОЯСУ УСТРОЙСТВА","DETECT FROM DEVICE TIME ZONE")}</button>
          </div>
          <div className="profile-edit-actions"><button className="primary-button" disabled={busy}>{tx("СОХРАНИТЬ ПРОФИЛЬ","SAVE PROFILE")}</button><button className="quiet-action" type="button" onClick={() => setProfileOpen(false)}>{tx("ОТМЕНА","CANCEL")}</button></div>
        </form>}

        {showCreate && <form className="create-panel" onSubmit={createMission}>
          <div className="panel-heading"><div><div className="eyebrow muted">{tx("НОВАЯ ЦЕЛЬ","NEW OBJECTIVE")}</div><h2>{tx("Создать миссию","Create mission")}</h2></div><button className="icon-button" type="button" onClick={() => setShowCreate(false)}><X size={17}/></button></div>
          <div className="create-fields">
            <label>{tx("НАЗВАНИЕ МИССИИ","MISSION TITLE")}<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={tx("Чего ты хочешь достичь?","What do you want to achieve?")} /></label>
            <label>{tx("СФЕРА ЖИЗНИ","LIFE AREA")}<select value={lifeArea} onChange={(event) => setLifeArea(event.target.value)}>{["career","business","health","fitness","education","finance","social","personal","entertainment","home"].map((item) => <option key={item} value={item}>{areaLabel(item, player.locale).toUpperCase()}</option>)}</select></label>
            <label>{tx("ШИРОТА","LATITUDE")}<input type="number" min="-90" max="90" step="any" value={missionLatitude} onChange={(event) => setMissionLatitude(event.target.value)} placeholder={tx("Необязательно","Optional")} /></label>
            <label>{tx("ДОЛГОТА","LONGITUDE")}<input type="number" min="-180" max="180" step="any" value={missionLongitude} onChange={(event) => setMissionLongitude(event.target.value)} placeholder={tx("Необязательно","Optional")} /></label>
            <label>{tx("ТИП МИССИИ","MISSION TYPE")}<select value={missionType} onChange={(event) => setMissionType(event.target.value as Mission["type"])}>{Object.keys(typeLabels).map((value) => <option key={value} value={value}>{missionTypeLabel(value as Mission["type"])}</option>)}</select></label>
            <label>{tx("СЛОЖНОСТЬ","DIFFICULTY")}<select value={missionDifficulty} onChange={(event) => setMissionDifficulty(event.target.value)}><option value="easy">{difficultyLabel("easy", player.locale)}</option><option value="normal">{difficultyLabel("normal", player.locale)}</option><option value="hard">{difficultyLabel("hard", player.locale)}</option><option value="elite">{difficultyLabel("elite", player.locale)}</option></select></label>{missionType === "daily" && <p className="daily-hint">{tx("Повторяется ежедневно в полночь по часовому поясу","Repeats daily at midnight in")} {player.timezone}. {tx("Незавершённая миссия истекает в конце дня. Без штрафов и потери опыта.","Incomplete missions expire at the end of the day. No penalties or XP loss.")}</p>}
            <label className="field-wide">{tx("ОПИСАНИЕ","DESCRIPTION")}<textarea rows={2} maxLength={5000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={tx("Добавь детали и критерии выполнения.","Add details and completion criteria.")} /></label>
            <label className="field-wide">{tx("ПОДЗАДАЧИ","SUBTASKS")} <textarea rows={3} value={subtaskText} onChange={(event) => setSubtaskText(event.target.value)} placeholder={tx("Одна подзадача на строку\nСоставить план\nСделать первый шаг","One subtask per line\nCreate a plan\nTake the first step")} /></label>
            <label className="toggle-field"><input type="checkbox" checked={requiresAll} onChange={(event) => setRequiresAll(event.target.checked)} /> {tx("ВСЕ ПОДЗАДАЧИ ДОЛЖНЫ БЫТЬ ВЫПОЛНЕНЫ","ALL SUBTASKS MUST BE COMPLETED")}</label>
          </div>
          <button className="primary-button" disabled={busy}><Plus size={16}/> {tx("СОЗДАТЬ МИССИЮ","CREATE MISSION")}</button>
        </form>}

        <section className="stats-grid" id="progress">
          <article className="stat-card level-card"><div className="stat-top"><span>{tx("УРОВЕНЬ ИГРОКА","PLAYER LEVEL")}</span><Shield size={17}/></div><div className="level-number">{String(level).padStart(2, "0")}</div><div className="level-track"><span style={{ width: `${levelProgress}%` }}/></div><div className="stat-foot"><span>{level === 1 ? tx("НОВИЧОК","ROOKIE") : tx("НА ПОДЪЁМЕ","RISING")}</span><span>{levelProgress} / 100 XP</span></div></article>
          <article className="stat-card"><div className="stat-top"><span>{tx("ВСЕГО ОПЫТА","TOTAL XP")}</span><Sparkles size={17}/></div><div className="stat-value">{String(totalXp).padStart(3, "0")}<span> XP</span></div><div className="stat-note">{tx("ЗА ВЫПОЛНЕННЫЕ МИССИИ","FROM COMPLETED MISSIONS")}</div></article>
          <article className="stat-card"><div className="stat-top"><span>{tx("АКТИВНЫЕ МИССИИ","ACTIVE MISSIONS")}</span><Target size={17}/></div><div className="stat-value">{String(overview?.active_missions ?? activeMissions.length).padStart(2, "0")}</div><div className="stat-note">{tx("ДОСТУПНЫ ИЛИ В ПРОЦЕССЕ","AVAILABLE OR IN PROGRESS")}</div></article>
          <article className="stat-card"><div className="stat-top"><span>{tx("ВЫПОЛНЕНО","COMPLETED")}</span><Flame size={17}/></div><div className="stat-value">{String(overview?.completed_missions ?? missions.filter((mission) => mission.status === "completed").length).padStart(2, "0")}</div><div className="stat-note">{tx("ТВОЯ ИСТОРИЯ ПОПОЛНЯЕТСЯ","YOUR STORY IS GROWING")}</div></article>
        </section>

        <section className="analytics-section" id="analytics">
          <div className="section-heading"><div><div className="eyebrow muted">{tx("ТВОЙ ПРОГРЕСС В ЦИФРАХ","YOUR PROGRESS IN NUMBERS")}</div><h2>{tx("Статистика","Statistics")}</h2></div>
            <label className="analytics-period">{tx("ПЕРИОД","PERIOD")}<select aria-label={tx("Период статистики","Analytics period")} value={analyticsDays} onChange={(event) => { const value = Number(event.target.value) as 7 | 30 | 90; setAnalyticsDays(value); window.localStorage.setItem("life-rpg-analytics-days", String(value)); }}><option value={7}>7 {tx("ДНЕЙ","DAYS")}</option><option value={30}>30 {tx("ДНЕЙ","DAYS")}</option><option value={90}>90 {tx("ДНЕЙ","DAYS")}</option></select></label>
          </div>
          {analytics && <>
            <div className="analytics-kpis">
              <article><span>{tx("ЗАВЕРШЕНО МИССИЙ","MISSIONS COMPLETED")}</span><strong>{analytics.summary.completed_missions}</strong><small>{tx("ЗА ВЫБРАННЫЙ ПЕРИОД","IN SELECTED PERIOD")}</small></article>
              <article><span>{tx("ЗАРАБОТАНО XP","XP EARNED")}</span><strong>+{analytics.summary.xp_awarded}</strong><small>{tx("КОРРЕКТИРОВКИ","CORRECTIONS")} −{analytics.summary.xp_corrections}</small></article>
              <article><span>{tx("АКТИВНОСТЬ","ACTIVITY")}</span><strong>{analytics.summary.activities}</strong><small>{analytics.summary.activity_minutes} {tx("МИНУТ В ЖУРНАЛЕ","MINUTES LOGGED")}</small></article>
              <article><span>{tx("АКТИВНЫЕ МИССИИ","ACTIVE MISSIONS")}</span><strong>{analytics.summary.active_missions}</strong><small>{tx("ТЕКУЩИЙ МОМЕНТ","RIGHT NOW")}</small></article>
            </div>
            <div className="analytics-grid">
              <article className="panel analytics-chart-panel"><div className="panel-heading"><div><div className="eyebrow muted">{tx("ДИНАМИКА НАГРАД","REWARD TRENDS")}</div><h3>{tx("Опыт по дням","XP by day")}</h3></div><Sparkles size={18}/></div>
                <div className="analytics-bars" role="img" aria-label={tx("Начисленный опыт по дням","XP awarded by day")}>{analytics.daily.map((day) => <div className="analytics-bar-column" key={day.date} title={`${day.date}: +${day.xp_awarded} XP`}><span>{day.xp_awarded || ""}</span><i style={{height:`${Math.max(day.xp_awarded>0?5:1,day.xp_awarded/maxDailyXp*100)}%`}}/><small>{new Date(`${day.date}T12:00:00`).toLocaleDateString(player.locale,{day:"2-digit",month:"2-digit",timeZone:analytics.timezone})}</small></div>)}</div>
              </article>
              <article className="panel analytics-chart-panel"><div className="panel-heading"><div><div className="eyebrow muted">{tx("РЕЗУЛЬТАТЫ","RESULTS")}</div><h3>{tx("Миссии по сферам","Missions by life area")}</h3></div><Target size={18}/></div>
                {analytics.by_area.length===0?<div className="journal-empty">{tx("За этот период миссий не завершено.","No missions completed during this period.")}</div>:<div className="analytics-area-list">{analytics.by_area.map((item)=> <div className="analytics-area-row" key={item.life_area}><div><b>{areaLabel(item.life_area, player.locale)}</b><span>{item.completed_missions} {tx("миссий","missions")} · {item.xp_awarded} XP</span></div><i><span style={{width:`${item.completed_missions/Math.max(1,...analytics.by_area.map((row)=>row.completed_missions))*100}%`}}/></i></div>)}</div>}
              </article>
            </div>
            <div className="analytics-footnote">{tx("ПЕРИОД","PERIOD")}: {analytics.from} — {analytics.to} · {tx("ЧАСОВОЙ ПОЯС","TIME ZONE")}: {analytics.timezone} · {tx("XP ПОКАЗАНО ДО КОРРЕКТИРОВОК В ОТДЕЛЬНОЙ СТРОКЕ","XP AWARDS ARE SHOWN BEFORE CORRECTIONS, WHICH ARE LISTED SEPARATELY")}</div>
          </>}
        </section>

        <section className="section-block xp-ledger-section" id="xp-ledger">
          <div className="section-heading"><div><div className="eyebrow muted">{tx("ИСТОРИЯ НАЧИСЛЕНИЙ","XP HISTORY")}</div><h2>{tx("Журнал опыта","XP ledger")}</h2></div><span className="mission-count">{xpTransactions.length} {tx("ПОСЛЕДНИЕ ЗАПИСИ","RECENT ENTRIES")}</span></div>
          {xpTransactions.length === 0 ? <div className="journal-empty">{tx("Здесь будут отображаться начисления и корректировки опыта.","XP awards and corrections will appear here.")}</div> :
            <div className="xp-ledger-list">{xpTransactions.slice(0, 12).map((transaction) => {
              const remaining = transaction.kind === "award" ? remainingAward(transaction) : null;
              return <article className="xp-ledger-entry" key={transaction.id}>
                <div className="xp-ledger-main"><b>{transaction.kind === "award" ? tx("НАГРАДА ЗА МИССИЮ","MISSION REWARD") : tx("КОРРЕКТИРОВКА ОПЫТА","XP CORRECTION")}</b><small>{new Date(transaction.created_at).toLocaleString(player.locale,{timeZone:player.timezone,dateStyle:"medium",timeStyle:"short"})}</small>{transaction.reason && <p>{transaction.reason}</p>}</div>
                <strong className={transaction.amount < 0 ? "xp-negative" : "xp-positive"}>{transaction.amount > 0 ? "+" : ""}{transaction.amount} XP</strong>
                {transaction.kind === "award" && remaining !== null && remaining > 0 && <button className="quiet-action" disabled={busy} onClick={() => { setCorrectionTarget(transaction.id); setCorrectionAmount(String(remaining)); setCorrectionReason(""); setCorrectionIdempotencyKey(crypto.randomUUID()); }}>{tx("ИСПРАВИТЬ","CORRECT")}</button>}
                {transaction.kind === "award" && remaining === 0 && <span className="mission-count">{tx("ПОЛНОСТЬЮ ОТМЕНЕНО","FULLY REVERSED")}</span>}
                {correctionTarget === transaction.id && <form className="xp-correction-form" onSubmit={submitCorrection}>
                  <label>{tx("СКОЛЬКО ОПЫТА ОТМЕНИТЬ","XP AMOUNT TO REVERSE")}<input type="number" min="1" max={remaining ?? 0} required value={correctionAmount} onChange={(event) => setCorrectionAmount(event.target.value)} /></label>
                  <label>{tx("ПРИЧИНА","REASON")}<input required minLength={3} maxLength={500} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} placeholder={tx("Почему это начисление ошибочно?","Why is this award incorrect?")} /></label>
                  <div><button className="primary-button" disabled={busy || Number(correctionAmount) > (remaining ?? 0)}>{tx("СОХРАНИТЬ КОРРЕКТИРОВКУ","SAVE CORRECTION")}</button><button type="button" className="quiet-action" onClick={() => { setCorrectionTarget(null); setCorrectionIdempotencyKey(""); }}>{tx("ОТМЕНА","CANCEL")}</button></div>
                </form>}
              </article>;
            })}</div>}
        </section>

        <section className="section-block event-history-section" id="event-history">
          <div className="section-heading"><div><div className="eyebrow muted">{tx("НЕИЗМЕНЯЕМАЯ ЛЕТОПИСЬ","AUDIT TRAIL")}</div><h2>{tx("История действий","Action history")}</h2></div><span className="mission-count">{gameEvents.length} {tx("СОБЫТИЙ","EVENTS")}</span></div>
          {gameEvents.length===0 ? <div className="journal-empty">{tx("Здесь будут отображаться изменения миссий, журнала и опыта.","Mission, journal and XP changes will appear here.")}</div> :
            <div className="xp-ledger-list">{gameEvents.slice(0,20).map((event)=>{const detail=eventDetail(event);return <article className="xp-ledger-entry" key={event.id}>
              <div className="xp-ledger-main"><b>{eventLabel(event.type,player.locale)}</b><small>{new Date(event.occurred_at).toLocaleString(player.locale,{timeZone:player.timezone,dateStyle:"medium",timeStyle:"short"})}</small>{detail&&<p>{detail}</p>}</div>
              <span className="mission-count">{event.type.startsWith("mission.")?tx("МИССИЯ","MISSION"):event.type.startsWith("activity.")?tx("ЖУРНАЛ","JOURNAL"):tx("XP","XP")}</span>
            </article>;})}</div>}
        </section>

        <section className="achievements-section" id="achievements">
          <div className="section-heading"><div><div className="eyebrow muted">{tx("ТВОИ ВЕХИ И ДОСТИЖЕНИЯ","YOUR MILESTONES AND ACHIEVEMENTS")}</div><h2>{tx("Коллекция наград","Achievement collection")}</h2></div><span className="mission-count">{achievementCount} / {achievements.length} {tx("ОТКРЫТО","UNLOCKED")}</span></div>
          <div className="achievement-grid">{achievements.map((a) => <article className={`achievement-card ${a.unlocked ? "is-unlocked" : "is-locked"}`} key={a.key}>
            <div className="achievement-emblem">{a.unlocked ? <Trophy size={21}/> : <Shield size={21}/>}</div>
            <div className="achievement-copy"><div className="achievement-category">{(player.locale === "en-US" ? ({missions:"MISSIONS",progress:"XP",exploration:"EXPLORATION",journal:"JOURNAL"} as Record<string,string>) : {missions:"МИССИИ",progress:"ОПЫТ",exploration:"ИССЛЕДОВАНИЕ",journal:"ЖУРНАЛ"})[a.category] || tx("ДОСТИЖЕНИЕ","ACHIEVEMENT")}</div><h3>{isEnglish ? achievementTranslations[a.key]?.title ?? a.title : a.title}</h3><p>{isEnglish ? achievementTranslations[a.key]?.description ?? a.description : a.description}</p>
              <div className="achievement-progress"><i><span style={{width:`${Math.min(100,a.progress/a.target*100)}%`}}/></i><small>{a.progress} / {a.target}{a.unlocked ? (player.locale === "en-US" ? " · UNLOCKED" : " · ОТКРЫТО") : ""}</small></div></div>
          </article>)}</div>
        </section>

        <section className="section-block" id="missions">
          <div className="section-heading"><div><div className="eyebrow muted">{tx("ЧТО ДАЛЬШЕ","WHAT\'S NEXT")}</div><h2>{tx("Центр миссий","Mission center")}</h2></div><span className="mission-count">{visibleMissions.length} {tx("ПОКАЗАНО","SHOWN")} · {missions.length}/{missionTotalCount || missions.length} {tx("ЗАГРУЖЕНО","LOADED")}</span></div>
          {missions.length > 0 && <div className="mission-filter-bar">
            <label className="mission-search-field"><span>{tx("ПОИСК","SEARCH")}</span><input aria-label={tx("ПОИСК МИССИЙ","SEARCH MISSIONS")} value={missionSearch} onChange={(event) => setMissionSearch(event.target.value)} placeholder={tx("Название, описание или сфера…","Title, description or life area…")} /></label>
            <label><span>{tx("ТИП","TYPE")}</span><select aria-label={tx("ФИЛЬТР ПО ТИПУ","FILTER BY TYPE")} value={missionTypeFilter} onChange={(event) => setMissionTypeFilter(event.target.value as typeof missionTypeFilter)}>
              <option value="all">{tx("Все типы","All types")}</option><option value="main">{tx("Основные","Main")}</option><option value="side">{tx("Побочные","Side")}</option><option value="daily">{tx("Ежедневные","Daily")}</option><option value="challenge">{tx("Испытания","Challenges")}</option>
            </select></label>
            <label><span>{tx("СТАТУС","STATUS")}</span><select aria-label={tx("ФИЛЬТР ПО СТАТУСУ","FILTER BY STATUS")} value={missionStatusFilter} onChange={(event) => setMissionStatusFilter(event.target.value as typeof missionStatusFilter)}>
              <option value="all">{tx("Все статусы","All statuses")}</option><option value="active">{tx("Активные","Active")}</option><option value="completed">{tx("Выполненные","Completed")}</option><option value="cancelled">{tx("Отменённые","Cancelled")}</option><option value="expired">{tx("Истёкшие","Expired")}</option>
            </select></label>
            <label><span>{tx("СОРТИРОВКА","SORT BY")}</span><select aria-label={tx("СОРТИРОВКА МИССИЙ","SORT MISSIONS")} value={missionSort} onChange={(event) => setMissionSort(event.target.value as typeof missionSort)}>
              <option value="recent">{tx("Сначала новые","Newest first")}</option><option value="due">{tx("Ближайший срок","Due soon")}</option><option value="xp">{tx("Больше XP","Most XP")}</option><option value="title">{tx("По названию","Title")}</option>
            </select></label>
            {(missionSearch || missionTypeFilter !== "all" || missionStatusFilter !== "all" || missionSort !== "recent" || selectedAreaFilter) &&
              <button type="button" className="mission-filter-reset" onClick={() => { setMissionSearch(""); setMissionTypeFilter("all"); setMissionStatusFilter("all"); setMissionSort("recent"); setSelectedAreaFilter(null); }}>{tx("СБРОСИТЬ","RESET")}</button>}
          </div>}
          {missions.length === 0 ? <div className="empty-state"><Target size={24}/><h3>{tx("Твоя история ждёт.","Your story is waiting.")}</h3><p>{tx("Создай первую миссию, чтобы получать опыт и двигаться вперёд.","Create your first mission to earn XP and move forward.")}</p><button className="primary-button" onClick={() => setShowCreate(true)}><Plus size={16}/> {tx("СОЗДАТЬ ПЕРВУЮ МИССИЮ","CREATE YOUR FIRST MISSION")}</button></div> :
            <div className="mission-grid">{visibleMissions.map((mission) => <article className={`mission-card ${mission.type === "main" ? "coral" : mission.type === "daily" ? "sun" : "mint"}`} key={mission.id}>
              <div className="mission-top"><span>{missionTypeLabel(mission.type)}</span><span className="mission-difficulty">{difficultyLabel(mission.difficulty, player.locale)}</span><span className="mission-dot"/></div>
              <h3>{mission.title}</h3><p>{mission.description || areaLabel(mission.life_area, player.locale).toUpperCase()}</p>
              <div className="mission-bottom"><span>{areaLabel(mission.life_area, player.locale).toUpperCase()} · {statusLabel(mission.status, player.locale)}</span><b>+{mission.xp_award} XP</b></div>
              {["available", "in_progress"].includes(mission.status) && !mission.definition_archived && <div className="definition-actions"><button type="button" disabled={busy} onClick={() => beginMissionEdit(mission)}>{tx("ИЗМЕНИТЬ","EDIT")}</button><button type="button" disabled={busy} onClick={() => archiveMissionDefinition(mission)}>{tx("В АРХИВ","ARCHIVE")}</button></div>}
              {editingMissionId === mission.id && <form className="definition-edit-form" onSubmit={(event) => saveMissionDefinition(event, mission)}>
                <label>{tx("НАЗВАНИЕ","TITLE")}<input required maxLength={160} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label>
                <label>{tx("СФЕРА ЖИЗНИ","LIFE AREA")}<select value={editLifeArea} onChange={(event) => setEditLifeArea(event.target.value)}>{["career","business","health","fitness","education","finance","social","personal","entertainment","home"].map((item) => <option key={item} value={item}>{areaLabel(item, player.locale).toUpperCase()}</option>)}</select></label>
                <label>{tx("СЛОЖНОСТЬ","DIFFICULTY")}<select value={editDifficulty} onChange={(event) => setEditDifficulty(event.target.value)}>{["easy","normal","hard","elite"].map((item) => <option key={item} value={item}>{difficultyLabel(item, player.locale)}</option>)}</select></label>
                <label>{tx("ШИРОТА","LATITUDE")}<input type="number" min="-90" max="90" step="any" value={editLatitude} onChange={(event) => setEditLatitude(event.target.value)} placeholder={tx("Необязательно","Optional")} /></label>
                <label>{tx("ДОЛГОТА","LONGITUDE")}<input type="number" min="-180" max="180" step="any" value={editLongitude} onChange={(event) => setEditLongitude(event.target.value)} placeholder={tx("Необязательно","Optional")} /></label>
                <label>{tx("ОПИСАНИЕ","DESCRIPTION")}<textarea rows={2} maxLength={5000} value={editDescription} onChange={(event) => setEditDescription(event.target.value)} /></label>
                <label className="toggle-field"><input type="checkbox" checked={editRequiresAll} onChange={(event) => setEditRequiresAll(event.target.checked)} /> {tx("ТРЕБОВАТЬ ВЫПОЛНЕНИЯ ВСЕХ ПОДЗАДАЧ В НОВЫХ МИССИЯХ","REQUIRE ALL SUBTASKS IN NEW MISSIONS")}</label>
                <div><button className="primary-button" disabled={busy}>{tx("СОХРАНИТЬ ИЗМЕНЕНИЯ","SAVE CHANGES")}</button><button type="button" className="quiet-action" onClick={() => setEditingMissionId(null)}>{tx("ОТМЕНА","CANCEL")}</button></div>
              </form>}{mission.type === "daily" && mission.due_at && <div className="daily-deadline">{mission.local_date} · {tx("СРОК","DUE")} {new Intl.DateTimeFormat(player.locale, { timeZone: mission.timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(mission.due_at))} · {mission.timezone}</div>}
              {mission.subtasks.length > 0 && <div className="subtask-list">{mission.subtasks.map((subtask) => <button key={subtask.id} className={`subtask-row ${subtask.completed ? "done" : ""}`} disabled={busy || subtask.completed || !["available", "in_progress"].includes(mission.status)} onClick={() => missionAction(mission, "start", subtask.id)}><span>{subtask.completed ? <Check size={13}/> : <span className="subtask-check"/>}</span>{subtask.title}<small>{subtask.required ? tx("ОБЯЗАТЕЛЬНО","REQUIRED") : tx("НЕОБЯЗАТЕЛЬНО","OPTIONAL")}</small></button>)}</div>}
              {["available", "in_progress"].includes(mission.status) && <div className="mission-actions">
                {mission.status === "available" && <button onClick={() => missionAction(mission, "start")} disabled={busy}>{tx("НАЧАТЬ","START")}</button>}
                <button onClick={() => missionAction(mission, "complete")} disabled={busy}>{tx("ВЫПОЛНИТЬ","COMPLETE")} <Check size={13}/></button>
                <button className="quiet-action" onClick={() => missionAction(mission, "cancel")} disabled={busy}>{tx("ОТМЕНА","CANCEL")}</button>
              </div>}
              {mission.status === "completed" && <div className="mission-state completed-state"><Check size={14}/> {tx("ВЫПОЛНЕНО","COMPLETED")} · +{mission.completion?.xp_awarded ?? mission.xp_award} XP</div>}
              {mission.status === "cancelled" && <div className="mission-state">{tx("ОТМЕНЕНО","CANCELLED")}</div>}
              {mission.status === "expired" && <div className="mission-state">{tx("ИСТЕКЛА","EXPIRED")}</div>}
            </article>)}</div>}
          {missions.length > 0 && visibleMissions.length === 0 && <div className="journal-empty">{tx("По выбранным условиям миссий нет.","No missions match the selected filters.")} <button type="button" className="quiet-action" onClick={() => { setSelectedAreaFilter(null); setMissionSearch(""); setMissionTypeFilter("all"); setMissionStatusFilter("all"); setMissionSort("recent"); }}>{tx("СБРОСИТЬ ФИЛЬТРЫ","RESET FILTERS")}</button></div>}
        {missionHasMore && <div className="load-more-row"><button type="button" className="quiet-action" disabled={missionLoadingMore} onClick={loadMoreMissions}>{missionLoadingMore ? tx("ЗАГРУЖАЕМ…","LOADING…") : tx("ЗАГРУЗИТЬ ЕЩЁ 100 МИССИЙ","LOAD 100 MORE MISSIONS")}</button><small>{missions.length} / {missionTotalCount}</small></div>}
        </section>

        <section className="lower-grid"><article className="panel map-panel" id="map"><div className="panel-heading"><div><div className="eyebrow muted">{tx("ТВОЯ ТЕРРИТОРИЯ","YOUR TERRITORY")}</div><h2>{tx("Карта мира","World map")}</h2></div><MapPinned size={19}/></div><button className="map-launch" type="button" onClick={() => setMapOpen(true)}><span className="map-launch-grid"/><span className="map-launch-top"><b>{tx("ВАЙС-СИТИ // КАРТА МИРА","VICE CITY // WORLD MAP")}</b><small>{tx("ОБЗОР МИССИЙ","MISSION OVERVIEW")}</small></span><span className="map-launch-center"><MapPinned size={28}/><strong>{tx("ОТКРЫТЬ КАРТУ МИРА","OPEN WORLD MAP")}</strong><small>{tx("ИССЛЕДУЙ МИССИИ И МЕСТА","EXPLORE MISSIONS AND PLACES")}</small></span><span className="map-launch-bottom"><span>{mapFeatures.length.toString().padStart(2,"0")} {tx("МЕСТА МИССИЙ","MISSION LOCATIONS")}</span><span>{tx("КАСАНИЕ / ПЕРЕТАСКИВАНИЕ / МАСШТАБ","TAP / DRAG / ZOOM")} <ArrowUpRight size={12}/></span></span></button><div className="panel-foot"><span>CARTOGRAPHY · OPENSTREETMAP</span><button type="button" onClick={() => setMapOpen(true)}>{tx("ОТКРЫТЬ НА ВЕСЬ ЭКРАН","OPEN FULL SCREEN")} <ArrowUpRight size={13}/></button></div></article><article className="panel areas-panel"><div className="panel-heading"><div><div className="eyebrow muted">{tx("РАЗВИВАЙ ПЕРСОНАЖА","DEVELOP YOUR CHARACTER")}</div><h2>{tx("Сферы жизни","Life areas")}</h2></div><Activity size={19}/></div><div className="area-list">{areas.map(({name,key,icon:Icon})=>{const count=missions.filter((mission)=>mission.life_area===key).length;return <button type="button" className={`area-row ${selectedAreaFilter===key?"area-row-active":""}`} key={key} aria-pressed={selectedAreaFilter===key} aria-label={tx(`Сфера ${name}, миссий: ${count}`, `${areaLabel(key, player.locale)} area, ${count} missions`)} onClick={()=>{setSelectedAreaFilter(selectedAreaFilter===key?null:key);document.getElementById("missions")?.scrollIntoView({behavior:"smooth",block:"start"});}}><span className="area-icon"><Icon size={17}/></span><b>{areaLabel(key, player.locale)}</b><span className="area-code">{String(count).padStart(2,"0")}</span><ChevronRight size={15}/></button>})}</div><div className="panel-foot"><span>{tx("10 СФЕР","10 AREAS")} · {missions.length} {tx("МИССИЙ","MISSIONS")}</span><button type="button" onClick={()=>setSelectedAreaFilter(null)}>{tx("СБРОСИТЬ ФИЛЬТР","RESET FILTER")} <ArrowUpRight size={13}/></button></div></article></section>
        <section className="journal-section" id="journal">
          <div className="section-heading"><div><div className="eyebrow muted">{tx("ТВОЯ ИСТОРИЯ","YOUR STORY")}</div><h2>{tx("Журнал активности","Activity journal")}</h2></div><span className="mission-count">{activities.length}/{activityTotalCount || activities.length} {tx("ЗАГРУЖЕНО","LOADED")}</span></div>
          <div className="journal-grid">
            <form className="panel journal-form" onSubmit={createActivity}>
              <div className="panel-heading"><div><div className="eyebrow muted">{tx("ЗАПИСАТЬ ДЕЙСТВИЕ","LOG AN ACTIVITY")}</div><h2>{tx("Добавить запись","Add entry")}</h2></div><Activity size={19}/></div>
              <label>{tx("ДЕЙСТВИЕ","ACTIVITY")}<input required maxLength={160} value={activityTitle} onChange={(event) => setActivityTitle(event.target.value)} placeholder={tx("Что ты сделал?","What did you do?")} /></label>
              <label>{tx("СФЕРА ЖИЗНИ","LIFE AREA")}<select value={activityArea} onChange={(event) => setActivityArea(event.target.value)}>{["career","business","health","fitness","education","finance","social","personal","entertainment","home"].map((item) => <option key={item} value={item}>{areaLabel(item, player.locale).toUpperCase()}</option>)}</select></label>
              <label>{tx("ЗАМЕТКА","NOTE")}<textarea rows={2} maxLength={5000} value={activityNote} onChange={(event) => setActivityNote(event.target.value)} placeholder={tx("Необязательно…","Optional…")} /></label>
              <label>{tx("ДЛИТЕЛЬНОСТЬ В МИНУТАХ","DURATION IN MINUTES")}<input type="number" min="0" max="1440" value={activityDuration} onChange={(event) => setActivityDuration(event.target.value)} placeholder={tx("Необязательно","Optional")} /></label>
              <button className="primary-button" disabled={busy}><Plus size={15}/> {tx("СОХРАНИТЬ В ЖУРНАЛ","SAVE TO JOURNAL")}</button>
              <small>{tx("Записи журнала не приносят игровой опыт.","Journal entries do not award XP.")}</small>
            </form>
            <article className="panel journal-list">
              <div className="panel-heading"><div><div className="eyebrow muted">{tx("ПОСЛЕДНЯЯ АКТИВНОСТЬ","LATEST ACTIVITY")}</div><h2>{tx("Последние записи","Recent entries")}</h2></div><CalendarDays size={19}/></div>
              {activities.length === 0 ? <div className="journal-empty">{tx("Здесь появится история твоей активности.","Your activity history will appear here.")}</div> :
                <div className="activity-list">{activities.map((item) => <div className="activity-entry" key={item.id}>
                  <span className="activity-bullet"/><div><b>{item.title}</b><p>{item.note || areaLabel(item.life_area, player.locale).toUpperCase()}</p><small>{new Date(item.occurred_at).toLocaleString(player.locale,{timeZone:player.timezone,dateStyle:"medium",timeStyle:"short"})} · {areaLabel(item.life_area, player.locale).toUpperCase()}{item.duration_minutes ? ` · ${item.duration_minutes} ${tx("МИН","MIN")}` : ""}</small>
                    <div className="activity-actions"><button type="button" disabled={busy} onClick={() => beginActivityEdit(item)}>{tx("ИЗМЕНИТЬ","EDIT")}</button><button type="button" disabled={busy} onClick={() => deleteActivity(item)}>{tx("УДАЛИТЬ","DELETE")}</button></div>
                    {editingActivityId === item.id && <form className="activity-edit-form" onSubmit={(event) => saveActivity(event, item)}>
                      <label>{tx("НАЗВАНИЕ","TITLE")}<input required maxLength={160} value={editActivityTitle} onChange={(event) => setEditActivityTitle(event.target.value)} /></label>
                      <label>{tx("СФЕРА ЖИЗНИ","LIFE AREA")}<select value={editActivityArea} onChange={(event) => setEditActivityArea(event.target.value)}>{["career","business","health","fitness","education","finance","social","personal","entertainment","home"].map((area) => <option key={area} value={area}>{areaLabel(area, player.locale).toUpperCase()}</option>)}</select></label>
                      <label>{tx("ЗАМЕТКА","NOTE")}<textarea rows={2} maxLength={5000} value={editActivityNote} onChange={(event) => setEditActivityNote(event.target.value)} /></label>
                      <label>{tx("ДЛИТЕЛЬНОСТЬ В МИНУТАХ","DURATION IN MINUTES")}<input type="number" min="0" max="1440" value={editActivityDuration} onChange={(event) => setEditActivityDuration(event.target.value)} /></label>
                      <div><button className="primary-button" disabled={busy}>{tx("СОХРАНИТЬ ЗАПИСЬ","SAVE ENTRY")}</button><button type="button" className="quiet-action" onClick={() => setEditingActivityId(null)}>{tx("ОТМЕНА","CANCEL")}</button></div>
                    </form>}
                  </div>
                </div>)}</div>}
              {activityHasMore && <div className="load-more-row"><button type="button" className="quiet-action" disabled={activityLoadingMore} onClick={loadMoreActivities}>{activityLoadingMore ? tx("ЗАГРУЖАЕМ…","LOADING…") : tx("ЗАГРУЗИТЬ ЕЩЁ 100 ЗАПИСЕЙ","LOAD 100 MORE ENTRIES")}</button><small>{activities.length}/{activityTotalCount}</small></div>}
              {deletedActivities.length > 0 && <div className="deleted-activity-section">
                <div className="eyebrow muted">{tx("НЕДАВНО УДАЛЁННЫЕ","RECENTLY DELETED")}</div>
                {deletedActivities.map((item) => <div className="deleted-activity-entry" key={item.id}><span>{item.title}</span><button type="button" disabled={busy} onClick={() => restoreActivity(item)}>{tx("ВОССТАНОВИТЬ","RESTORE")}</button></div>)}
              </div>}
            </article>
          </div>
        </section>
        <footer className="footer"><span>LIFE RPG © {tx("ЛИЧНОЕ ИЗДАНИЕ","PERSONAL EDITION")}</span><span>{tx("ТВОЯ ЖИЗНЬ. ТВОЯ ИСТОРИЯ.","YOUR LIFE. YOUR STORY.")}</span><span>{tx("СБОРКА 0.2.0 · ДЕМО-РЕЖИМ","BUILD 0.2.0 · DEMO MODE")}</span></footer>
      </section>
    </main>
  );
}
