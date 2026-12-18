"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// MapLibre GL 6 needs a same-origin worker bundle. Turbopack rewrites import.meta.url
// inside the package and its worker cannot reliably resolve the sibling shared chunk.
maplibregl.setWorkerUrl("/vendor/maplibre-gl/maplibre-gl-worker.mjs");
import { demoApi, isDemoMode } from "../lib/demo-api";
import { Crosshair, LocateFixed, MapPin, Minus, Plus, RotateCcw, X, ChevronDown, ChevronUp, Layers3, Search, ExternalLink, Maximize2 } from "lucide-react";

export type MissionMapFeature = {
  id: string;
  geometry: { type?: string; coordinates: [number, number] };
  properties: {
    title: string;
    mission_type: string;
    status: string;
    life_area: string;
    description?: string | null;
    difficulty?: string;
    xp_award?: number;
    due_at?: string | null;
  };
};

type Props = {
  features: MissionMapFeature[];
  onClose: () => void;
  locale?: "ru-RU" | "en-US";
};

type MapFeaturesResponse = {
  features: Array<{ id: string; geometry: { type?: string; coordinates: [number, number] }; properties: MissionMapFeature["properties"] }>;
  meta: { limit: number; offset: number; has_more: boolean };
};

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const normalizeLongitude = (value: number) => ((value + 180) % 360 + 360) % 360 - 180;

type MissionType = "main" | "side" | "daily" | "challenge";
const MISSION_TYPES: { id: MissionType; label: string; short: string; color: string }[] = [
  { id: "main", label: "Основные", short: "ОСН", color: "#f04d91" },
  { id: "side", label: "Побочные", short: "ПОБ", color: "#51d69a" },
  { id: "daily", label: "Ежедневные", short: "ЕЖЕД", color: "#f2c34e" },
  { id: "challenge", label: "Испытания", short: "ИСП", color: "#bd78e8" },
];
const PRIMARY_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    "carto-raster": {
      type: "raster",
      tiles: ["https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap &copy; CARTO",
    },
  },
  layers: [{ id: "carto-raster", type: "raster", source: "carto-raster" }],
};
const PRIMARY_STYLE: string | maplibregl.StyleSpecification = PRIMARY_RASTER_STYLE;
const FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    "esri-raster": {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      attribution: "Tiles &copy; Esri &mdash; Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), OpenStreetMap contributors, and the GIS User Community",
      maxzoom: 19,
    },
  },
  layers: [{ id: "esri-raster", type: "raster", source: "esri-raster" }],
};
const typeOf = (value: string): MissionType => MISSION_TYPES.some((item) => item.id === value) ? value as MissionType : "side";
const areaLabels: Record<string, string> = { career: "Карьера", business: "Бизнес", health: "Здоровье", fitness: "Фитнес", education: "Образование", finance: "Финансы", social: "Общение", personal: "Личное", entertainment: "Развлечения", home: "Дом" };
const areaLabelsEn: Record<string, string> = { career: "Career", business: "Business", health: "Health", fitness: "Fitness", education: "Education", finance: "Finance", social: "Social", personal: "Personal", entertainment: "Entertainment", home: "Home" };
const statusLabels: Record<string, string> = { available: "ДОСТУПНА", in_progress: "В ПРОЦЕССЕ", completed: "ВЫПОЛНЕНО", cancelled: "ОТМЕНЕНО", expired: "ИСТЕКЛА" };
const difficultyLabels: Record<string, string> = { easy: "ЛЁГКАЯ", normal: "СРЕДНЯЯ", hard: "СЛОЖНАЯ", elite: "ЭЛИТНАЯ" };

function applyViceCityCartography(map: MapLibreMap) {
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id.toLowerCase();
    try {
      if (layer.type === "background") map.setPaintProperty(layer.id, "background-color", "#152326");
      else if (layer.type === "fill" && /(water|ocean|lake|river)/.test(id)) map.setPaintProperty(layer.id, "fill-color", "#103b49");
      else if (layer.type === "fill" && /(park|green|wood|grass|forest|landcover)/.test(id)) {
        map.setPaintProperty(layer.id, "fill-color", "#536b48");
        map.setPaintProperty(layer.id, "fill-opacity", 0.9);
      } else if (layer.type === "fill" && /(building)/.test(id)) {
        map.setPaintProperty(layer.id, "fill-color", "#a99b88");
        map.setPaintProperty(layer.id, "fill-opacity", 0.62);
      } else if (layer.type === "line" && /(transportation|road|street|highway|motorway|bridge|tunnel)/.test(id)) {
        map.setPaintProperty(layer.id, "line-color", ["match", ["get", "class"], "motorway", "#ed9a83", "trunk", "#d9a77f", "primary", "#d6c1a0", "secondary", "#a5b59a", "tertiary", "#718b79", "#526b67"]);
        map.setPaintProperty(layer.id, "line-opacity", 0.95);
      } else if (layer.type === "symbol") {
        map.setPaintProperty(layer.id, "text-color", "#f0e8d2");
        map.setPaintProperty(layer.id, "text-halo-color", "#142326");
        map.setPaintProperty(layer.id, "text-halo-width", 1.5);
      }
    } catch { /* Provider styles can contain paint properties that are not overridable. */ }
  }
}

function toCollection(features: MissionMapFeature[], selectedId?: string): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: features.map((feature) => ({
      type: "Feature",
      id: feature.id,
      geometry: { type: "Point", coordinates: feature.geometry.coordinates },
      properties: { ...feature.properties, id: feature.id, selected: feature.id === selectedId },
    })),
  };
}

export default function MissionMap({ features, onClose, locale = "ru-RU" }: Props) {
  const en = locale === "en-US";
  const tr = useCallback((ru: string, english: string) => en ? english : ru, [en]);
  const localizedAreas = en ? areaLabelsEn : areaLabels;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleReadyRef = useRef(false);
  const baseMapRenderedRef = useRef(false);
  const fallbackAttemptedRef = useRef(false);
  const fallbackLoadingRef = useRef(false);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<MissionMapFeature | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed">("all");
  const [selectedAreaFilter, setSelectedAreaFilter] = useState<string | null>(null);
  const [enabledTypes, setEnabledTypes] = useState<MissionType[]>(["main", "side", "daily", "challenge"]);
  const isMobileMap = useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia("(max-width: 700px)");
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 700px)").matches,
    () => false,
  );
  const [legendOverride, setLegendOverride] = useState<boolean | null>(null);
  const legendOpen = legendOverride ?? !isMobileMap;
  const [searchQuery, setSearchQuery] = useState("");
  const [mapError, setMapError] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  const [mapRetryNonce, setMapRetryNonce] = useState(0);
  const [locationError, setLocationError] = useState("");
  const [mapFeatures, setMapFeatures] = useState(features);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapHasMore, setMapHasMore] = useState(false);
  const [mapLoadError, setMapLoadError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestRef = useRef<AbortController | null>(null);
  const loadViewportRef = useRef<(() => Promise<void>) | null>(null);
  const moveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleFeatures = useMemo(() => mapFeatures.filter((feature) =>
    enabledTypes.includes(typeOf(feature.properties.mission_type)) &&
    (!selectedAreaFilter || feature.properties.life_area === selectedAreaFilter) &&
    (statusFilter === "all" || (statusFilter === "completed" ? feature.properties.status === "completed" : feature.properties.status !== "completed")) &&
    (!searchQuery.trim() || `${feature.properties.title} ${feature.properties.description ?? ""} ${feature.properties.life_area} ${localizedAreas[feature.properties.life_area] ?? ""}`.toLocaleLowerCase(locale).includes(searchQuery.trim().toLocaleLowerCase(locale))),
  ), [mapFeatures, enabledTypes, statusFilter, selectedAreaFilter, searchQuery, localizedAreas, locale]);
  const visibleFeaturesRef = useRef(visibleFeatures);
  const mapFeaturesRef = useRef(features);
  const initialFeaturesRef = useRef(features);
  const initialMissionFitRef = useRef(false);
  const initialGlobalLoadAttemptedRef = useRef(false);
  const searchQueryRef = useRef(searchQuery);
  const lastFocusedQueryRef = useRef("");

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    styleReadyRef.current = false;
    baseMapRenderedRef.current = false;
    fallbackAttemptedRef.current = false;
    fallbackLoadingRef.current = false;
    if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: PRIMARY_STYLE,
        center: [0, 20],
        zoom: 1.7,
        minZoom: 1.5,
        maxZoom: 19,
        dragRotate: true,
        touchZoomRotate: true,
        pitchWithRotate: true,
        maxPitch: 65,
        attributionControl: false,
      });
    } catch (error) {
      // WebGL2 can be disabled by browser settings, remote desktops or GPU drivers.
      // Keep the map usable instead of leaving a black, empty fullscreen layer.
      console.error("MapLibre initialization failed; switching to raster fallback.", error);
      setWebglFallback(true);
      return;
    }
    mapRef.current = map;
    // The map can mount while its fullscreen dialog is still being laid out.
    // Keep the WebGL viewport synchronized with the real container dimensions.
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(containerRef.current);
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.on("error", () => {
      if (mapRef.current !== map || baseMapRenderedRef.current) return;
      // Switch to Esri World Street Map if the primary CARTO dark tiles fail.
      if (!fallbackAttemptedRef.current) {
        fallbackAttemptedRef.current = true;
        fallbackLoadingRef.current = true;
        setMapError(false);
        fallbackTimerRef.current = setTimeout(() => {
          if (mapRef.current === map && !baseMapRenderedRef.current) {
            fallbackLoadingRef.current = false;
            setMapError(true);
          }
        }, 12000);
        try {
          map.setStyle(FALLBACK_STYLE);
        } catch {
          fallbackLoadingRef.current = false;
          if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
          setMapError(true);
        }
        return;
      }
      if (!fallbackLoadingRef.current) setMapError(true);
    });
    map.on("style.load", () => {
      styleReadyRef.current = true;
      setMapError(false);
    });
    map.on("idle", () => {
      if (mapRef.current !== map || !map.isStyleLoaded()) return;
      const sourceIds = Object.keys(map.getStyle().sources ?? {});
      const hasBasemapSource = fallbackAttemptedRef.current
        ? Boolean(map.getSource("esri-raster"))
        : Boolean(map.getSource("carto-raster"));
      if (hasBasemapSource && map.areTilesLoaded()) {
        baseMapRenderedRef.current = true;
        fallbackLoadingRef.current = false;
        if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
        setMapError(false);
      }
    });
    map.on("style.load", () => {
      styleReadyRef.current = true;
      // Keep fallback loading active until the raster source has actually settled.
      // style.load only confirms that the style JSON was parsed, not that tiles rendered.
      setMapError(false);
      setLocationError("");
      applyViceCityCartography(map);
      const loadViewport = async () => {
        const bounds = map.getBounds();
        const globalInitialLoad = !initialMissionFitRef.current && !initialGlobalLoadAttemptedRef.current && !searchQueryRef.current.trim();
        const coversWorld = bounds.getEast() - bounds.getWest() >= 360;
        const params = new URLSearchParams({ limit: "2000", offset: "0" });
        // On first open, load all geolocated missions before applying a viewport.
        // Otherwise a new player opening the map over an empty part of the world
        // would see no missions even though their missions exist elsewhere.
        if (!globalInitialLoad && !coversWorld) {
          params.set("west", normalizeLongitude(bounds.getWest()).toFixed(6));
          params.set("south", Math.max(-90, bounds.getSouth()).toFixed(6));
          params.set("east", normalizeLongitude(bounds.getEast()).toFixed(6));
          params.set("north", Math.min(90, bounds.getNorth()).toFixed(6));
        }
        const query = searchQueryRef.current.trim();
        if (query) params.set("q", query);
        requestRef.current?.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        setMapLoading(true);
        setMapLoadError("");
        try {
          const payload = isDemoMode()
            ? await demoApi<MapFeaturesResponse>(`/api/v1/map/features?${params.toString()}`)
            : await (async () => {
                const response = await fetch(`${API_BASE}/api/v1/map/features?${params.toString()}`, {
                  credentials: "include", cache: "no-store", signal: controller.signal,
                });
                if (!response.ok) {
                  if (response.status === 401) throw new Error(tr("СЕАНС ИСТЁК. ВОЙДИТЕ В АККАУНТ ПОВТОРНО.","SESSION EXPIRED. PLEASE SIGN IN AGAIN."));
                  throw new Error(`${tr("НЕ УДАЛОСЬ ЗАГРУЗИТЬ МИССИИ","FAILED TO LOAD MISSIONS")} (HTTP ${response.status}).`);
                }
                return await response.json() as MapFeaturesResponse;
              })();
          if (controller.signal.aborted) return;
          const nextFeatures = payload.features.map((feature) => ({
            id: feature.id,
            geometry: feature.geometry,
            properties: feature.properties,
          }));
          mapFeaturesRef.current = nextFeatures;
          setMapFeatures(nextFeatures);
          setMapHasMore(payload.meta?.has_more ?? false);
          if (globalInitialLoad) {
            initialGlobalLoadAttemptedRef.current = true;
            if (nextFeatures.length > 0) initialMissionFitRef.current = true;
            if (nextFeatures.length > 1) {
              const allBounds = new maplibregl.LngLatBounds(nextFeatures[0].geometry.coordinates, nextFeatures[0].geometry.coordinates);
              nextFeatures.slice(1).forEach((feature) => allBounds.extend(feature.geometry.coordinates));
              map.fitBounds(allBounds, { padding: window.innerWidth <= 700 ? { top: 150, right: 70, bottom: 230, left: 28 } : 120, maxZoom: 12, duration: 500 });
            } else if (nextFeatures.length === 1) {
              map.flyTo({ center: nextFeatures[0].geometry.coordinates, zoom: 13, duration: 500 });
            }
          }
          if (query && query !== lastFocusedQueryRef.current && nextFeatures.length > 1) {
            const searchBounds = new maplibregl.LngLatBounds(nextFeatures[0].geometry.coordinates, nextFeatures[0].geometry.coordinates);
            nextFeatures.slice(1).forEach((feature) => searchBounds.extend(feature.geometry.coordinates));
            lastFocusedQueryRef.current = query;
            map.fitBounds(searchBounds, { padding: window.innerWidth <= 700 ? 90 : 130, maxZoom: 14, duration: 650 });
          } else if (query && query !== lastFocusedQueryRef.current && nextFeatures.length === 1) {
            lastFocusedQueryRef.current = query;
            map.flyTo({ center: nextFeatures[0].geometry.coordinates, zoom: 14, duration: 650 });
          }
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setMapLoadError(error instanceof Error ? error.message : tr("ОШИБКА ЗАГРУЗКИ МИССИЙ.","FAILED TO LOAD MISSIONS."));
        } finally {
          if (!controller.signal.aborted) setMapLoading(false);
        }
      };
      loadViewportRef.current = loadViewport;
      const scheduleViewportLoad = () => {
        if (moveTimerRef.current) clearTimeout(moveTimerRef.current);
        moveTimerRef.current = setTimeout(() => { void loadViewport(); }, 180);
      };
      map.on("moveend", scheduleViewportLoad);
      const initialFeatures = initialFeaturesRef.current;
      if (initialFeatures.length > 0) initialMissionFitRef.current = true;
      if (initialFeatures.length > 1) {
        const initialBounds = new maplibregl.LngLatBounds(initialFeatures[0].geometry.coordinates, initialFeatures[0].geometry.coordinates);
        initialFeatures.slice(1).forEach((feature) => initialBounds.extend(feature.geometry.coordinates));
        map.fitBounds(initialBounds, {
          padding: window.innerWidth <= 700
            ? { top: 150, right: 70, bottom: 230, left: 28 }
            : { top: 150, right: 90, bottom: 180, left: 330 },
          maxZoom: 12,
          duration: 0,
        });
      } else if (initialFeatures.length === 1) {
        map.jumpTo({ center: initialFeatures[0].geometry.coordinates, zoom: 13 });
      }
      void loadViewport();
      map.addSource("life-missions", {
        type: "geojson",
        data: toCollection(visibleFeaturesRef.current),
        cluster: true,
        clusterRadius: 52,
        clusterMaxZoom: 13,
        clusterProperties: {
          main_count: ["+", ["case", ["==", ["get", "mission_type"], "main"], 1, 0]],
          side_count: ["+", ["case", ["==", ["get", "mission_type"], "side"], 1, 0]],
          daily_count: ["+", ["case", ["==", ["get", "mission_type"], "daily"], 1, 0]],
          challenge_count: ["+", ["case", ["==", ["get", "mission_type"], "challenge"], 1, 0]],
        },
      });
      map.addLayer({
        id: "life-mission-cluster-glow", type: "circle", source: "life-missions",
        filter: ["has", "point_count"],
        paint: { "circle-radius": ["step", ["get", "point_count"], 22, 10, 28, 50, 35, 100, 43], "circle-color": "#f04d91", "circle-opacity": 0.2, "circle-blur": 0.8 },
      });
      map.addLayer({
        id: "life-mission-clusters", type: "circle", source: "life-missions",
        filter: ["has", "point_count"],
        paint: {
          "circle-radius": ["step", ["get", "point_count"], 15, 10, 19, 50, 24, 100, 29],
          "circle-color": ["step", ["get", "point_count"], "#275c72", 10, "#743d69", 50, "#a84673", 100, "#d14b79"],
          "circle-stroke-color": "#fff0df", "circle-stroke-width": 2,
          "circle-opacity": 0.96,
        },
      });
      map.addLayer({
        id: "life-mission-cluster-count", type: "symbol", source: "life-missions",
        filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Open Sans Bold"], "text-size": 12 },
        paint: { "text-color": "#fff8ec" },
      });
      map.addLayer({
        id: "life-mission-glow", type: "circle", source: "life-missions",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 8, 12, 16, 17, 22],
          "circle-color": ["match", ["get", "mission_type"], "main", "#f04d91", "daily", "#f2c34e", "challenge", "#bd78e8", "#51d69a"],
          "circle-opacity": ["case", ["get", "selected"], 0.62, 0.32], "circle-blur": 0.85,
        },
      });
      map.addLayer({
        id: "life-mission-points", type: "circle", source: "life-missions",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 4.5, 12, 7, 17, 10],
          "circle-color": ["match", ["get", "mission_type"], "main", "#f04d91", "daily", "#f2c34e", "challenge", "#bd78e8", "#51d69a"],
          "circle-stroke-color": ["case", ["get", "selected"], "#ffffff", "#fff4df"],
          "circle-stroke-width": ["case", ["get", "selected"], 3, 1.6],
          "circle-opacity": ["case", ["==", ["get", "status"], "completed"], 0.48, 1],
        },
      });
      map.addLayer({
        id: "life-mission-labels", type: "symbol", source: "life-missions", minzoom: 11,
        filter: ["!", ["has", "point_count"]],
        layout: { "text-field": ["get", "title"], "text-font": ["Open Sans Semibold"], "text-size": 10, "text-offset": [0, 1.35], "text-anchor": "top", "text-max-width": 12 },
        paint: { "text-color": "#fff2d8", "text-halo-color": "#10191d", "text-halo-width": 1.7 },
      });
      map.on("click", "life-mission-clusters", (event) => {
        const cluster = map.queryRenderedFeatures(event.point, { layers: ["life-mission-clusters"] })[0];
        const clusterId = cluster?.properties?.cluster_id;
        const source = map.getSource("life-missions") as GeoJSONSource;
        if (typeof clusterId !== "number") return;
        source.getClusterExpansionZoom(clusterId).then((zoom) => {
          const coordinates = (cluster.geometry as GeoJSON.Point).coordinates as [number, number];
          map.easeTo({ center: coordinates, zoom, duration: 500 });
        }).catch(() => undefined);
      });
      map.on("click", "life-mission-points", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === "string") {
          const feature = mapFeaturesRef.current.find((item) => item.id === id);
          if (feature) setSelectedSnapshot(feature);
        }
      });
      map.on("mouseenter", "life-mission-clusters", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "life-mission-clusters", () => { map.getCanvas().style.cursor = ""; });
      map.on("mouseenter", "life-mission-points", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "life-mission-points", () => { map.getCanvas().style.cursor = ""; });
      containerRef.current?.setAttribute("data-map-ready", "true");
    });
    return () => { requestRef.current?.abort(); loadViewportRef.current = null; if (moveTimerRef.current) clearTimeout(moveTimerRef.current); if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current); resizeObserver.disconnect(); map.remove(); mapRef.current = null; };
  }, [mapRetryNonce, tr]);

  useEffect(() => {
    searchQueryRef.current = searchQuery;
    if (!searchQuery.trim()) lastFocusedQueryRef.current = "";
    else if (searchQuery.trim() !== lastFocusedQueryRef.current) lastFocusedQueryRef.current = "";
    const timer = window.setTimeout(() => {
      if (loadViewportRef.current) void loadViewportRef.current();
    }, searchQuery.trim() ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [searchQuery, reloadNonce]);

  useEffect(() => {
    if (!features.length) return;
    mapFeaturesRef.current = features;
    initialFeaturesRef.current = features;
    // This effect synchronizes incoming mission props with the map's local, paginated collection.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMapFeatures(features);
    const map = mapRef.current;
    if (map && !initialMissionFitRef.current && map.isStyleLoaded()) {
      initialMissionFitRef.current = true;
      if (features.length > 1) {
        const bounds = new maplibregl.LngLatBounds(features[0].geometry.coordinates, features[0].geometry.coordinates);
        features.slice(1).forEach((feature) => bounds.extend(feature.geometry.coordinates));
        map.fitBounds(bounds, { padding: window.innerWidth <= 700 ? { top: 150, right: 70, bottom: 230, left: 28 } : 120, maxZoom: 12, duration: 500 });
      } else {
        map.flyTo({ center: features[0].geometry.coordinates, zoom: 13, duration: 500 });
      }
    }
  }, [features]);

  useEffect(() => {
    visibleFeaturesRef.current = visibleFeatures;
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const source = map.getSource("life-missions") as GeoJSONSource | undefined;
    if (source) source.setData(toCollection(visibleFeatures, selectedSnapshot?.id));
  }, [visibleFeatures, selectedSnapshot]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);


  const loadMoreSearchResults = async () => {
    if (!searchQuery.trim() || !mapHasMore || mapLoading) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setMapLoading(true);
    setMapLoadError("");
    try {
      const params = new URLSearchParams({ limit: "2000", offset: String(mapFeaturesRef.current.length), q: searchQuery.trim() });
      const payload = isDemoMode()
        ? await demoApi<MapFeaturesResponse>(`/api/v1/map/features?${params.toString()}`)
        : await (async () => {
            const response = await fetch(`${API_BASE}/api/v1/map/features?${params.toString()}`, {
              credentials: "include", cache: "no-store", signal: controller.signal,
            });
            if (!response.ok) throw new Error(`${tr("НЕ УДАЛОСЬ ДОГРУЗИТЬ РЕЗУЛЬТАТЫ","FAILED TO LOAD MORE RESULTS")} (HTTP ${response.status}).`);
            return await response.json() as MapFeaturesResponse;
          })();
      if (controller.signal.aborted) return;
      const known = new Set(mapFeaturesRef.current.map((feature) => feature.id));
      const next = payload.features.filter((feature) => !known.has(feature.id)).map((feature) => ({
        id: feature.id, geometry: feature.geometry, properties: feature.properties,
      }));
      const combined = [...mapFeaturesRef.current, ...next];
      mapFeaturesRef.current = combined;
      setMapFeatures(combined);
      setMapHasMore(payload.meta?.has_more ?? false);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMapLoadError(error instanceof Error ? error.message : tr("ОШИБКА ДОЗАГРУЗКИ.","FAILED TO LOAD MORE RESULTS."));
    } finally {
      if (!controller.signal.aborted) setMapLoading(false);
    }
  };


  const fitVisibleMissions = () => {
    const map = mapRef.current;
    const points = visibleFeaturesRef.current;
    if (!map || !points.length) return;
    if (points.length === 1) {
      map.flyTo({ center: points[0].geometry.coordinates, zoom: 14, duration: 650 });
      return;
    }
    const bounds = new maplibregl.LngLatBounds(points[0].geometry.coordinates, points[0].geometry.coordinates);
    points.slice(1).forEach((feature) => bounds.extend(feature.geometry.coordinates));
    map.fitBounds(bounds, {
      padding: window.innerWidth <= 700
        ? { top: 190, right: 68, bottom: 250, left: 24 }
        : { top: 145, right: 100, bottom: 165, left: 300 },
      maxZoom: 14,
      duration: 650,
    });
  };

  const zoom = (direction: 1 | -1) => mapRef.current?.easeTo({ zoom: mapRef.current.getZoom() + direction, duration: 250 });
  const locate = () => {
    const map = mapRef.current;
    if (!map || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => map.flyTo({ center: [position.coords.longitude, position.coords.latitude], zoom: 14, duration: 1200 }),
      () => setLocationError(tr("НЕ УДАЛОСЬ ОПРЕДЕЛИТЬ МЕСТОПОЛОЖЕНИЕ. ПРОВЕРЬТЕ ДОСТУП К ГЕОЛОКАЦИИ.", "COULD NOT DETERMINE YOUR LOCATION. CHECK GEOLOCATION PERMISSIONS.")),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  };
  const resetBearing = () => mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 450 });
  const toggleType = (type: MissionType) => setEnabledTypes((current) => current.includes(type) ? current.filter((item) => item !== type) : [...current, type]);
  const counts = (type: MissionType) => mapFeatures.filter((feature) => typeOf(feature.properties.mission_type) === type).length;
  const areaCounts = (area: string) => mapFeatures.filter((feature) => feature.properties.life_area === area).length;
  const selectedMatchesFilters = selectedSnapshot !== null &&
    enabledTypes.includes(typeOf(selectedSnapshot.properties.mission_type)) &&
    (!selectedAreaFilter || selectedSnapshot.properties.life_area === selectedAreaFilter) &&
    (statusFilter === "all" || (statusFilter === "completed"
      ? selectedSnapshot.properties.status === "completed"
      : selectedSnapshot.properties.status !== "completed"));
  const selectedForDisplay = selectedMatchesFilters ? selectedSnapshot : null;
  const localizedTypes: Record<MissionType, string> = en ? { main: "Main", side: "Side", daily: "Daily", challenge: "Challenges" } : { main: "Основные", side: "Побочные", daily: "Ежедневные", challenge: "Испытания" };
  const localizedStatus: Record<string, string> = en ? { available: "AVAILABLE", in_progress: "IN PROGRESS", completed: "COMPLETED", cancelled: "CANCELLED", expired: "EXPIRED" } : statusLabels;
  const localizedDifficulty: Record<string, string> = en ? { easy: "EASY", normal: "NORMAL", hard: "HARD", elite: "ELITE" } : difficultyLabels;

  return (
    <section className="game-map-screen" role="dialog" aria-modal="true" aria-label={tr("Карта мира LIFE RPG", "LIFE RPG world map")}>
      {webglFallback ? (
        <div className="game-map-raster-fallback" role="img" aria-label={tr("Карта мира","World map")}>
          <div className="game-map-raster-world">
            {Array.from({ length: 16 }, (_, index) => {
              const x = index % 4;
              const y = Math.floor(index / 4);
              return <img key={index} draggable={false} alt="" src={`https://tile.openstreetmap.org/2/${x}/${y}.png`} style={{ left: x * 256, top: y * 256 }} />;
            })}
            {visibleFeatures.map((feature) => {
              const [longitude, latitude] = feature.geometry.coordinates;
              const safeLatitude = Math.max(-85, Math.min(85, latitude));
              const sinLatitude = Math.sin(safeLatitude * Math.PI / 180);
              const x = ((normalizeLongitude(longitude) + 180) / 360) * 1024;
              const y = (0.5 - Math.log((1 + sinLatitude) / (1 - sinLatitude)) / (4 * Math.PI)) * 1024;
              return <button key={feature.id} type="button" className={`game-map-raster-marker ${typeOf(feature.properties.mission_type)}`} style={{ left: x, top: y }} title={feature.properties.title} aria-label={feature.properties.title} onClick={() => setSelectedSnapshot(feature)} />;
            })}
          </div>
          <div className="game-map-raster-note">{tr("УПРОЩЁННЫЙ РЕЖИМ КАРТЫ · БЕЗ WEBGL","SIMPLIFIED MAP MODE · WEBGL UNAVAILABLE")}</div>
        </div>
      ) : <div className="game-map-canvas" ref={containerRef} />}
      <div className="game-map-vignette" />
      <header className="game-map-topbar">
        <div className="game-map-brand"><span className="game-map-palm">✦</span><b>LIFE <em>RPG</em></b><small>{tr("ЛИЧНЫЙ МИР","PERSONAL WORLD")}</small></div>
        <div className="game-map-heading"><span>{tr("КАРТА МИРА", "WORLD MAP")}</span><small>{visibleFeatures.length.toLocaleString(locale)} {tr("МЕСТ МИССИЙ", "MISSION LOCATIONS")}</small></div>
        <button className="map-back-button" type="button" onClick={onClose}><X size={18}/><span>{tr("В ИГРУ", "BACK TO GAME")}</span></button>
      </header>
      <nav className="game-map-filters" aria-label={tr("Фильтры миссий", "Mission filters")}>
        <button type="button" className={statusFilter === "all" ? "selected" : ""} aria-pressed={statusFilter === "all"} onClick={() => setStatusFilter("all")}>{tr("ВСЕ", "ALL")}</button>
        <button type="button" className={statusFilter === "active" ? "selected" : ""} aria-pressed={statusFilter === "active"} onClick={() => setStatusFilter("active")}>{tr("АКТИВНЫЕ", "ACTIVE")}</button>
        <button type="button" className={statusFilter === "completed" ? "selected" : ""} aria-pressed={statusFilter === "completed"} onClick={() => setStatusFilter("completed")}>{tr("ЗАВЕРШЁННЫЕ", "COMPLETED")}</button>
      </nav>
      <aside className={`game-map-sidebar ${legendOpen ? "is-open" : "is-closed"}`}>
        <button className="map-sidebar-heading" type="button" aria-expanded={legendOpen} onClick={() => setLegendOverride(!legendOpen)}>
          <span><Layers3 size={15}/> {tr("ЛЕГЕНДА КАРТЫ", "MAP LEGEND")}</span>{legendOpen ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
        </button>
        {legendOpen && <>
          <div className="map-sidebar-count">{mapFeatures.length.toLocaleString(locale)} {tr("МИССИЙ В ОБЛАСТИ", "MISSIONS IN VIEW")}</div>
          <label className="map-search"><Search size={14}/><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder={tr("Поиск по всем миссиям", "Search all missions")} aria-label={tr("Поиск миссий и районов", "Search missions and areas")}/>{searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label={tr("Очистить поиск","Clear search")}>×</button>}</label>
          <div className="map-category-list">
            {MISSION_TYPES.map((item) => (
              <button type="button" key={item.id} className={`map-category ${enabledTypes.includes(item.id) ? "enabled" : "disabled"}`} onClick={() => toggleType(item.id)} aria-pressed={enabledTypes.includes(item.id)}>
                <i style={{ background: item.color, boxShadow: `0 0 11px ${item.color}88` }} />
                <span>{localizedTypes[item.id]}</span><b>{counts(item.id)}</b>
              </button>
            ))}
          </div>
          <div className="map-sidebar-divider"/>
          <div className="map-area-heading">{tr("СФЕРЫ ЖИЗНИ", "LIFE AREAS")}</div>
          <div className="map-area-list">
            <button type="button" className={selectedAreaFilter === null ? "map-area-chip selected" : "map-area-chip"} aria-pressed={selectedAreaFilter === null} onClick={() => setSelectedAreaFilter(null)}>{tr("ВСЕ", "ALL")} <b>{mapFeatures.length}</b></button>
            {Object.entries(areaLabels).map(([id, label]) => (
              <button type="button" key={id} className={selectedAreaFilter === id ? "map-area-chip selected" : "map-area-chip"} aria-pressed={selectedAreaFilter === id} onClick={() => setSelectedAreaFilter((current) => current === id ? null : id)}>
                {(localizedAreas[id] ?? label).toUpperCase()} <b>{areaCounts(id)}</b>
              </button>
            ))}
          </div>
          <div className="map-sidebar-divider"/>
          <button className="map-locate-row" type="button" onClick={locate}><Crosshair size={15}/> {tr("МОЁ ПОЛОЖЕНИЕ", "MY LOCATION")}</button>
          <small className="map-sidebar-hint">{tr("Геолокация включается только по нажатию.", "Location is used only when requested.")}</small>
        </>}
      </aside>
      <div className="game-map-controls">
        <button type="button" aria-label={tr("Показать все миссии","Fit all missions")} onClick={fitVisibleMissions} disabled={!visibleFeatures.length}><Maximize2 size={16}/></button>
        <button type="button" aria-label={tr("Сбросить поворот карты","Reset map bearing")} onClick={resetBearing}><RotateCcw size={16}/></button>
        <button type="button" aria-label={tr("Приблизить","Zoom in")} onClick={() => zoom(1)}><Plus size={18}/></button>
        <button type="button" aria-label={tr("Отдалить","Zoom out")} onClick={() => zoom(-1)}><Minus size={18}/></button>
        <button type="button" aria-label={tr("Моё положение","My location")} onClick={locate}><LocateFixed size={17}/></button>
      </div>
      {(mapLoading || mapHasMore || mapLoadError || locationError || (!visibleFeatures.length && !mapLoading)) && <div className="map-data-status" role="status" aria-live="polite"><span>{mapLoading ? tr("ЗАГРУЖАЕМ МИССИИ…", "LOADING MISSIONS…") : mapLoadError || locationError ? (mapLoadError || locationError) : !visibleFeatures.length ? searchQuery.trim() ? tr("ПО ЭТОМУ ЗАПРОСУ НИЧЕГО НЕ НАЙДЕНО.", "NO MISSIONS MATCH THIS SEARCH.") : !mapFeatures.length ? tr("ПОКА НЕТ МИССИЙ С УКАЗАННЫМ МЕСТОМ. ДОБАВЬ КООРДИНАТЫ В ЗАДАНИЕ — ОНО ПОЯВИТСЯ НА КАРТЕ.", "NO MISSIONS HAVE A LOCATION YET. ADD A PLACE TO A MISSION TO SHOW IT ON THE MAP.") : tr("НЕТ МИССИЙ, ПОДХОДЯЩИХ ПОД ВЫБРАННЫЕ ФИЛЬТРЫ.", "NO MISSIONS MATCH THE SELECTED FILTERS.") : mapHasMore ? (searchQuery.trim() ? tr("НАЙДЕНЫ ДОПОЛНИТЕЛЬНЫЕ РЕЗУЛЬТАТЫ.", "MORE SEARCH RESULTS AVAILABLE.") : tr("ПОКАЗАНО НЕ ВСЁ: ПРИБЛИЗЬТЕ КАРТУ ДЛЯ ДЕТАЛЬНОЙ ЗАГРУЗКИ.", "MORE MISSIONS AVAILABLE: ZOOM IN TO LOAD DETAILS.")) : ""}</span>{mapHasMore && searchQuery.trim() && <button type="button" disabled={mapLoading} onClick={() => void loadMoreSearchResults()}>{mapLoading ? tr("ЗАГРУЖАЕМ…","LOADING…") : tr("ЕЩЁ РЕЗУЛЬТАТЫ","LOAD MORE")}</button>}{(mapLoadError || locationError) && <button type="button" onClick={() => { setLocationError(""); setReloadNonce((value) => value + 1); }}>{tr("ПОВТОРИТЬ", "RETRY")}</button>}</div>}
      <div className="game-map-bottom">
        {selectedForDisplay ? (
          <div className="map-selected-mission">
            <div className="map-selected-kicker"><MapPin size={12}/> {localizedTypes[typeOf(selectedForDisplay.properties.mission_type)].toUpperCase()} · {tr("ВЫБРАННАЯ МИССИЯ", "SELECTED MISSION")}</div>
            <strong>{selectedForDisplay.properties.title}</strong>
            <span>{(localizedAreas[selectedForDisplay.properties.life_area] ?? selectedForDisplay.properties.life_area).toUpperCase()} · {localizedDifficulty[selectedForDisplay.properties.difficulty ?? "normal"] ?? "NORMAL"} · {localizedStatus[selectedForDisplay.properties.status] ?? selectedForDisplay.properties.status.toUpperCase()}</span>
            {selectedForDisplay.properties.description && <p className="map-selected-description">{selectedForDisplay.properties.description}</p>}
            <div className="map-selected-meta"><b>+{selectedForDisplay.properties.xp_award ?? 0} XP</b>{selectedForDisplay.properties.due_at && <span>{tr("ДО ","DUE ")}{new Date(selectedForDisplay.properties.due_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</span>}</div>
            <div className="map-selected-actions">
              <button type="button" className="map-route-button" onClick={() => {
                const [longitude, latitude] = selectedForDisplay.geometry.coordinates;
                const destination = `${latitude},${longitude}`;
                window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=walking`, "_blank", "noopener,noreferrer");
              }}><ExternalLink size={13}/> {tr("ПОСТРОИТЬ МАРШРУТ","BUILD ROUTE")}</button>
              <button type="button" className="map-clear-button" onClick={() => setSelectedSnapshot(null)}>{tr("СНЯТЬ ВЫБОР", "CLEAR SELECTION")}</button>
            </div>
          </div>
        ) : (
          <div className="map-bottom-caption"><span>{visibleFeatures.length.toString().padStart(2, "0")}</span><div><b>{tr("МИССИИ НА КАРТЕ", "MISSIONS ON MAP")}</b><small>{tr("ВЫБЕРИ МАРКЕР, ЧТОБЫ ОТКРЫТЬ ЗАДАНИЕ", "SELECT A MARKER TO VIEW THE MISSION")}</small></div></div>
        )}
        <div className="map-legend">{MISSION_TYPES.map((item) => <span key={item.id}><i className={`${item.id}-dot`}/>{localizedTypes[item.id]}</span>)}</div>
      </div>
      {mapError && <div className="game-map-error" role="alert"><span>{tr("НЕ УДАЛОСЬ ЗАГРУЗИТЬ ОСНОВУ КАРТЫ. ПРОВЕРЬТЕ ПОДКЛЮЧЕНИЕ ИЛИ ПОВТОРИТЕ ПОПЫТКУ.", "THE BASE MAP COULD NOT BE LOADED. CHECK YOUR CONNECTION OR RETRY.")}</span><div><button type="button" onClick={() => { setMapError(false); setMapRetryNonce((value) => value + 1); }}>{tr("ПОВТОРИТЬ ЗАГРУЗКУ", "RETRY MAP")}</button><button type="button" onClick={onClose}>{tr("ЗАКРЫТЬ КАРТУ", "CLOSE MAP")}</button></div></div>}
      <div className="game-map-attribution">© CARTO · ESRI · OPENSTREETMAP</div>
    </section>
  );
}
