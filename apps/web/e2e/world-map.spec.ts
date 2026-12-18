import { expect, test } from "@playwright/test";

const player = {
  id: "player-1",
  login: "tester",
  display_name: "TEST PLAYER",
  timezone: "Europe/Amsterdam",
};

const missionFeature = {
  type: "Feature",
  id: "mission-1",
  geometry: { type: "Point", coordinates: [0, 20] },
  properties: {
    title: "Тестовая миссия",
    description: "Проверка выбора маркера на карте",
    difficulty: "normal",
    xp_award: 100,
    mission_type: "main",
    life_area: "career",
    status: "available",
    due_at: null,
  },
};

async function mockBackend(page: import("@playwright/test").Page, withMission = false, failStyleOnce = false, paginateSearch = false) {
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) {
      await route.fulfill({ json: player });
    } else if (path.endsWith("/missions")) {
      await route.fulfill({ json: { items: [] } });
    } else if (path.endsWith("/game/analytics")) {
      await route.fulfill({ json: {
        days: 30, timezone: "Europe/Amsterdam", from: "2026-11-16", to: "2026-12-15",
        summary: { completed_missions: 0, xp_awarded: 0, xp_corrections: 0, net_xp: 0, activities: 0, activity_minutes: 0, active_missions: 0 },
        daily: Array.from({ length: 30 }, (_, index) => ({ date: `2026-11-${String(index + 16).padStart(2, "0")}`, completed_missions: 0, xp_awarded: 0, xp_corrections: 0, activities: 0, activity_minutes: 0 })),
        by_area: [], by_type: [],
      } });
    } else if (path.endsWith("/game/achievements")) {
      await route.fulfill({ json: { items: [], unlocked_count: 0, total_count: 11 } });
    } else if (path.endsWith("/game/overview")) {
      await route.fulfill({
        json: {
          player: { level: 1, xp: 0, xp_in_level: 0, xp_to_next_level: 100 },
          active_missions: 0,
          completed_missions: 0,
        },
      });
    } else if (path.endsWith("/activities/deleted") || path.endsWith("/activities") || path.endsWith("/game/xp-transactions")) {
      await route.fulfill({ json: { items: [] } });
    } else if (path.endsWith("/map/features")) {
      const hasSearch = Boolean(url.searchParams.get("q"));
      const offset = Number(url.searchParams.get("offset") || 0);
      if (paginateSearch && hasSearch) {
        const secondFeature = {
          ...missionFeature,
          id: "mission-2",
          properties: { ...missionFeature.properties, title: "Вторая тестовая миссия" },
        };
        await route.fulfill({
          json: {
            type: "FeatureCollection",
            features: [offset === 0 ? missionFeature : secondFeature],
            meta: { limit: 2000, offset, has_more: offset === 0 },
          },
        });
      } else {
        await route.fulfill({
          json: {
            type: "FeatureCollection",
            features: withMission && !hasSearch ? [missionFeature] : [],
            meta: { limit: 2000, offset, has_more: false },
          },
        });
      }
    } else {
      await route.fulfill({ json: {} });
    }
  });

  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=", "base64");
  await page.route("https://basemaps.cartocdn.com/dark_all/**/*.png", async (route) => {
    if (failStyleOnce) {
      await route.fulfill({ status: 503, body: "Temporary CARTO dark tile failure" });
      return;
    }
    await route.fulfill({ status: 200, contentType: "image/png", body: pixel });
  });
  await page.route("https://basemaps.cartocdn.com/light_all/**/*.png", async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: pixel });
  });
}

test("player opens the world map, searches, and closes it with Escape", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/");
  await expect(page.getByText("TEST PLAYER", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /ОТКРЫТЬ КАРТУ МИРА/i }).click();
  await expect(page.getByRole("dialog", { name: "Карта мира LIFE RPG" })).toBeVisible();
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");

  const search = page.getByRole("textbox", { name: "Поиск миссий и районов" });
  const globalSearchRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname.endsWith("/api/v1/map/features") &&
      url.searchParams.get("q") === "missing mission";
  });
  await search.fill("missing mission");
  await globalSearchRequest;
  await expect(page.getByText("ПО ЭТОМУ ЗАПРОСУ НИЧЕГО НЕ НАЙДЕНО.")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Карта мира LIFE RPG" })).toHaveCount(0);
});


test("global map search can load additional result pages", async ({ page }) => {
  await mockBackend(page, false, false, true);
  await page.goto("/");
  await page.getByRole("button", { name: /ОТКРЫТЬ КАРТУ МИРА/i }).click();
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");

  const search = page.getByRole("textbox", { name: "Поиск миссий и районов" });
  await search.fill("тестовая");
  await expect(page.getByText("НАЙДЕНЫ ДОПОЛНИТЕЛЬНЫЕ РЕЗУЛЬТАТЫ.")).toBeVisible();

  const nextPage = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname.endsWith("/api/v1/map/features") &&
      url.searchParams.get("q") === "тестовая" &&
      url.searchParams.get("offset") === "1";
  });
  await page.getByRole("button", { name: "ЕЩЁ РЕЗУЛЬТАТЫ" }).click();
  await nextPage;
  await expect(page.locator(".game-map-heading small")).toContainText("2");
  await expect(page.getByRole("button", { name: "ЕЩЁ РЕЗУЛЬТАТЫ" })).toHaveCount(0);
});

test("world map controls remain usable on a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(page, true);
  await page.goto("/");
  await page.getByRole("button", { name: /ОТКРЫТЬ КАРТУ МИРА/i }).click();

  const dialog = page.getByRole("dialog", { name: "Карта мира LIFE RPG" });
  await expect(dialog).toBeVisible();
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");
  await expect(page.getByRole("button", { name: "Приблизить" })).toBeVisible();
  const legendToggle = page.getByRole("button", { name: /ЛЕГЕНДА КАРТЫ/i });
  await expect(legendToggle).toBeVisible();
  await expect(legendToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("textbox", { name: "Поиск миссий и районов" })).toHaveCount(0);
  await legendToggle.click();
  await expect(legendToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("textbox", { name: "Поиск миссий и районов" })).toBeVisible();
  await expect(page.getByRole("button", { name: /В ИГРУ/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "ВСЕ", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1 МИССИЙ В ОБЛАСТИ")).toBeVisible();
  await expect(page.locator(".map-area-chip")).toHaveCount(11);
  const careerArea = page.getByRole("button", { name: /КАРЬЕРА 1/i });
  await expect(careerArea).toHaveAttribute("aria-pressed", "false");
  await careerArea.click();
  await expect(careerArea).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".map-bottom-caption")).toContainText("01");
  await careerArea.click();
  await expect(careerArea).toHaveAttribute("aria-pressed", "false");

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test("world map starts its self-hosted MapLibre worker and renders CARTO tiles", async ({ page }) => {
  await mockBackend(page, false, false);
  const workerFailures: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("Worker failed to load")) workerFailures.push(message.text());
  });
  await page.goto("/");
  const workerAsset = page.waitForResponse((response) =>
    response.url().includes("/vendor/maplibre-gl/maplibre-gl-worker.mjs") && response.status() === 200,
  );
  const primaryTile = page.waitForResponse((response) => response.url().includes("basemaps.cartocdn.com/dark_all/") && response.url().endsWith(".png") && response.status() === 200);
  await page.getByRole("button", { name: /ОТКРЫТЬ КАРТУ МИРА/i }).click();
  await workerAsset;
  await primaryTile;
  await expect.poll(() => workerFailures).toHaveLength(0);
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");
  await expect(page.locator(".game-map-error")).toHaveCount(0);
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
});

test("world map falls back to CARTO light tiles when dark tiles fail", async ({ page }) => {
  await mockBackend(page, false, true);
  await page.goto("/");
  const fallbackTile = page.waitForResponse((response) => response.url().includes("basemaps.cartocdn.com/light_all/") && response.url().endsWith(".png") && response.status() === 200);
  await page.getByRole("button", { name: /ОТКРЫТЬ КАРТУ МИРА/i }).click();
  await fallbackTile;
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");
  await expect(page.locator(".game-map-error")).toHaveCount(0);
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
});


test("geolocation denial does not mark the entire world map as unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_success: PositionCallback, error: PositionErrorCallback) => {
          error({ code: 1, message: "Permission denied", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
        },
      },
    });
  });
  await mockBackend(page, true);
  await page.goto("/");
  await page.getByRole("button", { name: /ОТКРЫТЬ КАРТУ МИРА/i }).click();
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");
  await page.getByRole("button", { name: "Моё положение", exact: true }).click();
  await expect(page.locator(".map-data-status")).toContainText("НЕ УДАЛОСЬ ОПРЕДЕЛИТЬ МЕСТОПОЛОЖЕНИЕ");
  await expect(page.locator(".game-map-error")).toHaveCount(0);
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
});
