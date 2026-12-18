test("определение миссии редактируется и отправляется в архив", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const original = page.locator(".mission-card").filter({ hasText: "Выстроить личную систему управления" });
  await original.getByRole("button", { name: "ИЗМЕНИТЬ" }).click();
  const form = original.locator(".definition-edit-form");
  await form.getByLabel("НАЗВАНИЕ").fill("Обновлённая система управления");
  await form.getByRole("button", { name: "СОХРАНИТЬ ИЗМЕНЕНИЯ" }).click();
  const updated = page.locator(".mission-card").filter({ hasText: "Обновлённая система управления" });
  await expect(updated).toBeVisible();
  await updated.getByRole("button", { name: "В АРХИВ" }).click();
  await expect(updated.getByRole("button", { name: "В АРХИВ" })).toHaveCount(0);
  await expect(updated.getByRole("button", { name: "ИЗМЕНИТЬ" })).toHaveCount(0);
});

test("запись журнала редактируется без потери заметки и длительности", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await page.getByLabel("ДЕЙСТВИЕ").fill("Первоначальная запись");
  await page.getByLabel("ЗАМЕТКА").fill("Черновая заметка");
  await page.getByLabel("ДЛИТЕЛЬНОСТЬ В МИНУТАХ").fill("20");
  await page.getByRole("button", { name: "СОХРАНИТЬ В ЖУРНАЛ" }).click();
  const entry = page.locator(".activity-entry").filter({ hasText: "Первоначальная запись" });
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "ИЗМЕНИТЬ" }).click();
  const editForm = page.locator(".activity-edit-form");
  await editForm.getByLabel("НАЗВАНИЕ").fill("Обновлённая запись");
  await editForm.getByLabel("ЗАМЕТКА").fill("Сохранённая заметка");
  await editForm.getByLabel("ДЛИТЕЛЬНОСТЬ В МИНУТАХ").fill("45");
  await editForm.getByRole("button", { name: "СОХРАНИТЬ ЗАПИСЬ" }).click();
  const updated = page.locator(".activity-entry").filter({ hasText: "Обновлённая запись" });
  await expect(updated).toContainText("Сохранённая заметка");
  await expect(updated).toContainText("45 МИН");
});

test("обязательные подзадачи блокируют завершение миссии до выполнения", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "НОВАЯ МИССИЯ" }).click();
  await page.getByLabel("НАЗВАНИЕ МИССИИ").fill("Миссия с обязательным шагом");
  await page.getByRole("textbox", { name: "ПОДЗАДАЧИ" }).fill("Подготовить результат");
  await page.getByRole("checkbox", { name: "ВСЕ ПОДЗАДАЧИ ДОЛЖНЫ БЫТЬ ВЫПОЛНЕНЫ" }).check();
  await page.getByRole("button", { name: "СОЗДАТЬ МИССИЮ" }).click();
  const mission = page.locator(".mission-card").filter({ hasText: "Миссия с обязательным шагом" });
  await expect(mission).toBeVisible();
  await mission.getByRole("button", { name: "НАЧАТЬ" }).click();
  await expect(mission).toContainText("В ПРОЦЕССЕ");
  await mission.getByRole("button", { name: /ВЫПОЛНИТЬ/ }).click();
  await expect(mission).toContainText("В ПРОЦЕССЕ");
  await expect(page.locator(".dashboard-alert.error-alert")).toContainText("Сначала выполни обязательные подзадачи");
  await expect(mission).toContainText("ОБЯЗАТЕЛЬНО");
  await mission.getByRole("button", { name: /Подготовить результат/ }).click();
  await mission.getByRole("button", { name: /ВЫПОЛНИТЬ/ }).click();
  await expect(mission.locator(".mission-state")).toContainText("ВЫПОЛНЕНО");
});

import { expect, test } from "@playwright/test";

test("дашборд сохраняет ширину на основных desktop, tablet и mobile viewport", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /С возвращением/ })).toBeVisible();
  for (const width of [320, 360, 375, 390, 430, 560, 700, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("сбой вторичного API не скрывает рабочую панель и повторная загрузка восстанавливает данные", async ({ page }) => {
  let missionRequests = 0;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/auth/me") {
      await route.fulfill({ json: { id: "player-1", login: "owner", display_name: "Тестовый игрок", timezone: "Europe/Amsterdam", locale: "ru-RU" } });
    } else if (path === "/api/v1/missions") {
      missionRequests += 1;
      if (missionRequests === 1) await route.fulfill({ status: 503, json: { detail: "Mission service unavailable" } });
      else await route.fulfill({ json: { items: [] } });
    } else if (path === "/api/v1/game/overview") {
      await route.fulfill({ json: { player: { level: 1, xp: 0, xp_in_level: 0, xp_to_next_level: 100 }, active_missions: 0, completed_missions: 0 } });
    } else if (path === "/api/v1/game/analytics") {
      await route.fulfill({ json: { days: 30, timezone: "Europe/Amsterdam", from: "2026-01-01", to: "2026-01-30", summary: { completed_missions: 0, xp_awarded: 0, xp_corrections: 0, net_xp: 0, activities: 0, activity_minutes: 0, active_missions: 0 }, daily: [], by_area: [], by_type: [] } });
    } else if (path === "/api/v1/game/achievements") {
      await route.fulfill({ json: { items: [], unlocked_count: 0 } });
    } else if (path === "/api/v1/activities" || path === "/api/v1/activities/deleted" || path === "/api/v1/game/xp-transactions") {
      await route.fulfill({ json: { items: [] } });
    } else if (path === "/api/v1/map/features") {
      await route.fulfill({ json: { type: "FeatureCollection", features: [], meta: { limit: 500, has_more: false } } });
    } else {
      await route.fulfill({ status: 404, json: { detail: "Not found" } });
    }
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /С возвращением, Тестовый игрок/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Центр миссий" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Часть данных не загрузилась" })).toContainText("миссии");
  await expect(page.getByLabel("ЛОГИН")).toHaveCount(0);
  await page.getByRole("button", { name: "ПОВТОРИТЬ" }).click();
  await expect.poll(() => missionRequests).toBe(2);
  await expect(page.getByRole("status").filter({ hasText: "Часть данных не загрузилась" })).toHaveCount(0);
});

test("обычный ответ 401 показывает форму входа, а не экран сетевой ошибки", async ({ page }) => {
  await page.route("**/api/v1/auth/me", async (route) => {
    await route.fulfill({ status: 401, json: { detail: "Authentication required" } });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "С возвращением." })).toBeVisible();
  await expect(page.getByLabel("ЛОГИН")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Не удалось загрузить профиль." })).toHaveCount(0);
});

test("ошибка сервера при загрузке профиля не маскируется под выход из аккаунта и восстанавливается", async ({ page }) => {
  let profileRequests = 0;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/auth/me") {
      profileRequests += 1;
      if (profileRequests === 1) return route.fulfill({ status: 503, json: { detail: "Сервер временно недоступен" } });
      return route.fulfill({ json: { id: "player-1", login: "owner", display_name: "Вернувшийся игрок", timezone: "Europe/Amsterdam", locale: "ru-RU" } });
    }
    if (path === "/api/v1/missions") return route.fulfill({ json: { items: [] } });
    if (path === "/api/v1/game/overview") return route.fulfill({ json: { player: { level: 1, xp: 0, xp_in_level: 0, xp_to_next_level: 100 }, active_missions: 0, completed_missions: 0 } });
    if (path === "/api/v1/game/analytics") return route.fulfill({ json: { days: 30, timezone: "Europe/Amsterdam", from: "2026-01-01", to: "2026-01-30", summary: { completed_missions: 0, xp_awarded: 0, xp_corrections: 0, net_xp: 0, activities: 0, activity_minutes: 0, active_missions: 0 }, daily: [], by_area: [], by_type: [] } });
    if (path === "/api/v1/game/achievements") return route.fulfill({ json: { items: [], unlocked_count: 0 } });
    if (path === "/api/v1/activities" || path === "/api/v1/activities/deleted" || path === "/api/v1/game/xp-transactions") return route.fulfill({ json: { items: [] } });
    if (path === "/api/v1/map/features") return route.fulfill({ json: { type: "FeatureCollection", features: [], meta: { limit: 500, has_more: false } } });
    return route.fulfill({ status: 404, json: { detail: "Not found" } });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Не удалось загрузить профиль." })).toBeVisible();
  await expect(page.getByRole("button", { name: /ПОВТОРИТЬ ПОДКЛЮЧЕНИЕ/ })).toBeVisible();
  await expect(page.getByLabel("ЛОГИН")).toHaveCount(0);
  await page.getByRole("button", { name: /ПОВТОРИТЬ ПОДКЛЮЧЕНИЕ/ }).click();
  await expect.poll(() => profileRequests).toBe(2);
  await expect(page.getByRole("heading", { name: /С возвращением, Вернувшийся игрок/ })).toBeVisible();
});


test("ежедневные миссии обновляются по локальной дате и сохраняют просрочку", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T12:00:00Z") });
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const dailyCards = page.locator(".mission-card").filter({ hasText: "Двигаться не менее 30 минут" });
  await expect(dailyCards).toHaveCount(1);

  await page.clock.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  await page.reload();

  await expect(dailyCards).toHaveCount(2);
  await expect(page.locator("#event-history")).toContainText("Ежедневная миссия просрочена");
  await expect(dailyCards.filter({ has: page.locator(".mission-bottom", { hasText: "ИСТЕКЛА" }) })).toHaveCount(1);
  await expect(dailyCards.filter({ has: page.locator(".mission-bottom", { hasText: "ДОСТУПНА" }) })).toHaveCount(1);
});

test("деморежим открывает русский интерфейс и позволяет пройти цикл миссии", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /С возвращением, Игрок/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Центр миссий" })).toBeVisible();
  await expect(page.getByRole("button", { name: "НОВАЯ МИССИЯ" })).toBeVisible();
  await expect(page.getByLabel("ЛОГИН")).toHaveCount(0);

  await page.getByRole("button", { name: "НОВАЯ МИССИЯ" }).click();
  await page.getByLabel("НАЗВАНИЕ МИССИИ").fill("Проверить деморежим");
  await page.getByRole("textbox", { name: "ПОДЗАДАЧИ" }).fill("Первый шаг");
  await page.getByRole("button", { name: "СОЗДАТЬ МИССИЮ" }).click();

  const mission = page.locator(".mission-card").filter({ hasText: "Проверить деморежим" });
  await expect(mission).toBeVisible();
  await mission.getByRole("button", { name: "НАЧАТЬ" }).click();
  await expect(mission).toContainText("В ПРОЦЕССЕ");
  await mission.getByRole("button", { name: /Первый шаг/ }).click();
  await expect(mission).toContainText("Первый шаг");
  await expect(mission).toContainText("В ПРОЦЕССЕ");
  await mission.getByRole("button", { name: /ВЫПОЛНИТЬ/ }).click();
  await expect(mission.locator(".mission-state")).toContainText("ВЫПОЛНЕНО");
  await expect(page.locator(".stat-card").filter({ hasText: "ВСЕГО ОПЫТА" })).toContainText("125 XP");
});


test("статистика строится по данным миссий, XP и журнала и меняет период", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const section = page.locator("#analytics");
  await expect(section.getByRole("heading", { name: "Статистика" })).toBeVisible();
  await expect(section).toContainText("ЗАВЕРШЕНО МИССИЙ");
  await expect(section).toContainText("ЗАРАБОТАНО XP");
  await expect(section).toContainText("100");
  await expect(section).toContainText("Миссии по сферам");
  await section.getByLabel("Период статистики").selectOption("7");
  await expect(section.getByLabel("Период статистики")).toHaveValue("7");
  await expect(section.locator(".analytics-bars .analytics-bar-column")).toHaveCount(7);
  await page.reload();
  await expect(section.getByLabel("Период статистики")).toHaveValue("7");
});

test("деморежим сохраняет и восстанавливает записи журнала", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  await page.getByLabel("ДЕЙСТВИЕ").fill("Проверка журнала");
  await page.getByRole("button", { name: "СОХРАНИТЬ В ЖУРНАЛ" }).click();
  const entry = page.locator(".activity-entry").filter({ hasText: "Проверка журнала" });
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "УДАЛИТЬ" }).click();
  const deleted = page.locator(".deleted-activity-entry").filter({ hasText: "Проверка журнала" });
  await expect(deleted).toBeVisible();
  await deleted.getByRole("button", { name: "ВОССТАНОВИТЬ" }).click();
  await expect(page.locator(".activity-entry").filter({ hasText: "Проверка журнала" })).toBeVisible();
});

test("демоданные содержат русские названия и локации в одном районе карты", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#152326" } }] },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "ОТКРЫТЬ КАРТУ МИРА" }).click();
  await expect(page.getByRole("dialog", { name: "Карта мира LIFE RPG" })).toBeVisible();
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");
  await expect(page.getByText("МИССИИ НА КАРТЕ")).toBeVisible();
  const search = page.getByLabel("Поиск миссий и районов");
  await search.fill("несуществующая локация");
  await expect(page.locator(".map-data-status")).toContainText("ПО ЭТОМУ ЗАПРОСУ НИЧЕГО НЕ НАЙДЕНО");
  await page.getByRole("button", { name: "Очистить поиск" }).click();
  await expect(page.getByText("ПО ЭТОМУ ЗАПРОСУ НИЧЕГО НЕ НАЙДЕНО")).toHaveCount(0);
  await expect(search).toHaveValue("");
});


test("сферы жизни показывают десять направлений и фильтруют миссии", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const areas = ["Карьера", "Бизнес", "Здоровье", "Фитнес", "Образование", "Финансы", "Общение", "Личное", "Развлечения", "Дом"];
  for (const area of areas) {
    await expect(page.getByRole("button", { name: new RegExp(`Сфера ${area}`) })).toBeVisible();
  }
  await expect(page.locator(".area-row")).toHaveCount(10);
  await page.getByRole("button", { name: /Сфера Карьера/ }).click();
  await expect(page.locator("#missions .mission-count")).toContainText("ПОКАЗАНО");
  await expect(page.locator("#missions .mission-card")).toHaveCount(1);
  await expect(page.locator("#missions .mission-card")).toContainText("КАРЬЕРА");
  await page.getByRole("button", { name: /Сфера Карьера/ }).click();
  await expect(page.locator("#missions .mission-count")).toContainText("ПОКАЗАНО");
});



test("игровой профиль редактируется и сохраняется в деморежиме", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки профиля" }).click();
  await expect(page.getByRole("heading", { name: "Игровой профиль" })).toBeVisible();
  await page.getByLabel("ИМЯ ИГРОКА").fill("Новый игрок");
  await page.getByLabel("ЧАСОВОЙ ПОЯС").fill("Europe/Amsterdam");
  await page.getByRole("button", { name: "СОХРАНИТЬ ПРОФИЛЬ" }).click();
  await expect(page.getByRole("heading", { name: /С возвращением, Новый игрок/ })).toBeVisible();
  await expect(page.locator(".top-actions")).toContainText("Europe/Amsterdam");
  await page.reload();
  await expect(page.getByRole("heading", { name: /С возвращением, Новый игрок/ })).toBeVisible();
});


test("центр миссий фильтрует по поиску, типу, статусу и сортирует", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const cards = page.locator("#missions .mission-card");
  await expect(cards).toHaveCount(5);
  await page.getByLabel("ПОИСК МИССИЙ").fill("личную систему");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Выстроить личную систему управления");
  await page.getByLabel("ПОИСК МИССИЙ").fill("");
  await page.getByLabel("ФИЛЬТР ПО ТИПУ").selectOption("challenge");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Завершить важный этап проекта");
  await page.getByLabel("ФИЛЬТР ПО ТИПУ").selectOption("all");
  await page.getByLabel("ФИЛЬТР ПО СТАТУСУ").selectOption("completed");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Читать и делать заметки 20 минут");
  await page.getByLabel("ФИЛЬТР ПО СТАТУСУ").selectOption("all");
  await page.getByLabel("СОРТИРОВКА МИССИЙ").selectOption("xp");
  await expect(cards.first()).toContainText("Выстроить личную систему управления");
  await page.getByLabel("ФИЛЬТР ПО СТАТУСУ").selectOption("active");
  await expect(cards).toHaveCount(4);
  await page.getByLabel("ФИЛЬТР ПО СТАТУСУ").selectOption("all");
  await page.getByLabel("ПОИСК МИССИЙ").fill("ничего не найдено");
  await expect(cards).toHaveCount(0);
  await expect(page.getByText("По выбранным условиям миссий нет.")).toBeVisible();
  await page.getByRole("button", { name: "СБРОСИТЬ ФИЛЬТРЫ" }).click();
  await expect(cards).toHaveCount(5);
  await expect(page.getByLabel("ПОИСК МИССИЙ")).toHaveValue("");
});


test("деморежим показывает каталог достижений и уже открытые награды", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const section = page.locator("#achievements");
  await expect(section.getByRole("heading", { name: "Коллекция наград" })).toBeVisible();
  await expect(section.locator(".achievement-card")).toHaveCount(11);
  await expect(section).toContainText("3 / 11 ОТКРЫТО");
  await expect(section.locator(".achievement-card.is-unlocked")).toHaveCount(3);
  await expect(section.getByText("Первый шаг")).toBeVisible();
  await expect(section.getByText("Первая сотня")).toBeVisible();
});


test("язык профиля переключается на английский и сохраняется после перезагрузки", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки профиля" }).click();
  await page.getByLabel("ЯЗЫК ИНТЕРФЕЙСА").selectOption("en-US");
  await page.getByRole("button", { name: "СОХРАНИТЬ ПРОФИЛЬ" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("link", { name: /Overview/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Statistics" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mission center" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Activity journal" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Achievement collection" })).toBeVisible();
  await expect(page.getByText("First Step")).toBeVisible();
  await expect(page.getByText("First Hundred")).toBeVisible();
  await expect(page.getByLabel("FILTER BY TYPE")).toBeVisible();
  await expect(page.getByLabel("FILTER BY TYPE").locator("option", { hasText: "Main" })).toHaveCount(1);
  await page.getByRole("button", { name: /OPEN WORLD MAP/ }).click();
  await expect(page.getByRole("dialog", { name: "LIFE RPG world map" })).toBeVisible();
  await expect(page.getByPlaceholder("Search all missions")).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("link", { name: /Overview/ })).toBeVisible();
});


test("PWA manifest exposes installable app metadata and icons", async ({ page }) => {
  await page.goto("/");
  const response = await page.request.get("/manifest.webmanifest");
  expect(response.ok()).toBeTruthy();
  const manifest = await response.json();
  expect(manifest.name).toContain("LIFE RPG");
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.icons).toHaveLength(3);
  for (const icon of manifest.icons) {
    const iconResponse = await page.request.get(icon.src);
    expect(iconResponse.ok()).toBeTruthy();
    expect(iconResponse.headers()["content-type"]).toContain("image/svg+xml");
  }
});

test("service worker is served and provides a safe offline fallback", async ({ page }) => {
  await page.goto("/");
  const response = await page.request.get("/sw.js");
  expect(response.ok()).toBeTruthy();
  const worker = await response.text();
  expect(worker).toContain('const CACHE_NAME = "life-rpg-shell-v1"');
  expect(worker).toContain("caches.match(OFFLINE_URL)");
  expect(worker).toContain("request.mode === \"navigate\"");
  expect(worker).toContain("API responses and user data are never cached");
  const offline = await page.request.get("/offline.html");
  expect(offline.ok()).toBeTruthy();
  expect(await offline.text()).toContain("Ты вне сети");
});

test("service worker действительно показывает офлайн-страницу при потере сети", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("Service worker did not control the page")), 10_000);
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        window.clearTimeout(timeout);
        resolve();
      }, { once: true });
    });
  });

  try {
    await page.context().setOffline(true);
    await page.goto("/__life_rpg_offline_e2e__");
    await expect(page.getByRole("heading", { name: "Ты вне сети" })).toBeVisible();
    await expect(page.getByText(/синхронизации миссий и прогресса/)).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
});

test("мобильная компоновка не создаёт горизонтальную прокрутку и сохраняет доступ к HUD карты", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#152326" } }] },
  }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /С возвращением/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.getByRole("button", { name: "ОТКРЫТЬ КАРТУ МИРА" }).click();
  const map = page.getByRole("dialog", { name: "Карта мира LIFE RPG" });
  await expect(map).toBeVisible();
  await expect(page.locator(".game-map-canvas")).toHaveAttribute("data-map-ready", "true");
  await expect(map.getByRole("navigation", { name: "Фильтры миссий" })).toBeVisible();
  await expect(map.locator(".map-sidebar-heading")).toBeVisible();
  await expect(map.locator(".game-map-controls button")).toHaveCount(5);
  await expect(map.getByRole("button", { name: "Показать все миссии" })).toBeVisible();
  await expect(map.locator(".game-map-bottom")).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  const filters = await map.locator(".game-map-filters").boundingBox();
  const sidebar = await map.locator(".game-map-sidebar").boundingBox();
  const controls = await map.locator(".game-map-controls").boundingBox();
  expect(filters).not.toBeNull();
  expect(sidebar).not.toBeNull();
  expect(controls).not.toBeNull();
  expect(sidebar!.x + sidebar!.width).toBeLessThan(controls!.x);
  expect(filters!.y + filters!.height).toBeLessThan(sidebar!.y);
});


test("центр миссий загружает следующие страницы без потери уже показанных карточек", async ({ page }) => {
  const missions = Array.from({ length: 101 }, (_, index) => ({
    id: `mission-${index + 1}`,
    definition_id: `definition-${index + 1}`,
    definition_archived: false,
    definition_version: 1,
    definition: null,
    location_latitude: null,
    location_longitude: null,
    requires_all_subtasks: false,
    title: `Архивная миссия ${String(index + 1).padStart(3, "0")}`,
    description: "Проверка постраничной загрузки.",
    type: "side",
    life_area: "personal",
    difficulty: "normal",
    status: "completed",
    xp_award: 25,
    created_at: new Date(Date.now() - index * 1000).toISOString(),
    started_at: null,
    completed_at: new Date().toISOString(),
    local_date: null,
    timezone: "Europe/Amsterdam",
    due_at: null,
    subtasks: [],
    completion: { xp_awarded: 25, replayed: false },
  }));
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/v1/auth/me") return route.fulfill({ json: { id: "player-1", login: "owner", display_name: "Тестовый игрок", timezone: "Europe/Amsterdam", locale: "ru-RU" } });
    if (path === "/api/v1/missions") {
      const offset = Number(url.searchParams.get("offset") || 0);
      const limit = Number(url.searchParams.get("limit") || 100);
      return route.fulfill({ json: { items: missions.slice(offset, offset + limit), total_count: missions.length, has_more: offset + limit < missions.length, limit, offset } });
    }
    if (path === "/api/v1/game/overview") return route.fulfill({ json: { player: { level: 1, xp: 0, xp_in_level: 0, xp_to_next_level: 100 }, active_missions: 0, completed_missions: 101 } });
    if (path === "/api/v1/game/analytics") return route.fulfill({ json: { days: 30, timezone: "Europe/Amsterdam", from: "2026-01-01", to: "2026-01-30", summary: { completed_missions: 101, xp_awarded: 0, xp_corrections: 0, net_xp: 0, activities: 0, activity_minutes: 0, active_missions: 0 }, daily: [], by_area: [], by_type: [] } });
    if (path === "/api/v1/game/achievements") return route.fulfill({ json: { items: [], unlocked_count: 0, total_count: 0 } });
    if (path === "/api/v1/activities" || path === "/api/v1/activities/deleted" || path === "/api/v1/game/xp-transactions") return route.fulfill({ json: { items: [] } });
    if (path === "/api/v1/map/features") return route.fulfill({ json: { type: "FeatureCollection", features: [], meta: { limit: 500, has_more: false } } });
    return route.fulfill({ status: 404, json: { detail: "Not found" } });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /С возвращением/ })).toBeVisible();
  await expect(page.locator(".mission-card")).toHaveCount(100);
  await page.getByRole("button", { name: "ЗАГРУЗИТЬ ЕЩЁ 100 МИССИЙ" }).click();
  await expect(page.locator(".mission-card")).toHaveCount(101);
  await expect(page.locator("#missions .mission-count")).toContainText("101/101");
  await expect(page.getByRole("button", { name: "ЗАГРУЗИТЬ ЕЩЁ 100 МИССИЙ" })).toHaveCount(0);
});


test("журнал активности загружает историю страницами и не теряет записи", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /С возвращением/ })).toBeVisible();
  await page.evaluate(() => {
    const key = "life-rpg-demo-state-v2";
    const state = JSON.parse(localStorage.getItem(key) || "{}");
    state.activities = Array.from({ length: 101 }, (_, index) => ({
      id: `journal-${index + 1}`,
      title: `Запись журнала ${String(index + 1).padStart(3, "0")}`,
      life_area: "personal",
      note: "Проверка постраничной истории.",
      duration_minutes: 15,
      occurred_at: new Date(Date.now() - index * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      version: 1,
      deleted_at: null,
    }));
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await expect(page.locator(".activity-entry")).toHaveCount(100);
  await expect(page.locator("#journal .mission-count")).toContainText("100/101");
  await page.getByRole("button", { name: "ЗАГРУЗИТЬ ЕЩЁ 100 ЗАПИСЕЙ" }).click();
  await expect(page.locator(".activity-entry")).toHaveCount(101);
  await expect(page.locator("#journal .mission-count")).toContainText("101/101");
  await expect(page.getByRole("button", { name: "ЗАГРУЗИТЬ ЕЩЁ 100 ЗАПИСЕЙ" })).toHaveCount(0);
});


test("создание миссии сохраняет выбранную сложность и нормализует название", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "НОВАЯ МИССИЯ" }).click();
  await page.getByLabel("НАЗВАНИЕ МИССИИ").fill("  Подготовить запуск  ");
  await page.getByLabel("СЛОЖНОСТЬ").selectOption("elite");
  await page.getByRole("button", { name: "СОЗДАТЬ МИССИЮ" }).click();

  const createdCard = page.locator(".mission-card").filter({ hasText: "Подготовить запуск" });
  await expect(createdCard).toContainText("ЭЛИТНАЯ");
  const saved = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("life-rpg-demo-state-v2") || "{}");
    return state.missions.find((mission: { title: string }) => mission.title === "Подготовить запуск");
  });
  expect(saved).toMatchObject({
    title: "Подготовить запуск",
    difficulty: "elite",
    definition: { difficulty: "elite" },
  });
});


test("отмена миссии сохраняет терминальный статус и не начисляет опыт", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "НОВАЯ МИССИЯ" }).click();
  await page.getByLabel("НАЗВАНИЕ МИССИИ").fill("Отменённая задача");
  await page.getByRole("button", { name: "СОЗДАТЬ МИССИЮ" }).click();

  const card = page.locator(".mission-card").filter({ hasText: "Отменённая задача" });
  const before = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("life-rpg-demo-state-v2") || "{}");
    return state.ledger.reduce((total: number, entry: { amount: number }) => total + entry.amount, 0);
  });
  await card.getByRole("button", { name: "ОТМЕНА" }).click();
  await expect(card).toContainText("ОТМЕНЕНО");

  const after = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("life-rpg-demo-state-v2") || "{}");
    const mission = state.missions.find((item: { title: string }) => item.title === "Отменённая задача");
    return {
      status: mission.status,
      xp: state.ledger.reduce((total: number, entry: { amount: number }) => total + entry.amount, 0),
    };
  });
  expect(after.status).toBe("cancelled");
  expect(after.xp).toBe(before);
  await expect(card.locator(".mission-actions")).toHaveCount(0);
});


test("деморежим корректирует XP с частичным списанием и сохраняет исходное начисление", async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __LIFE_RPG_DEMO_MODE__?: boolean }).__LIFE_RPG_DEMO_MODE__ = true;
  });
  await page.goto("/");
  const ledger = page.locator("#xp-ledger");
  const award = ledger.locator(".xp-ledger-entry").filter({ hasText: "НАГРАДА ЗА МИССИЮ" }).first();
  await expect(award).toContainText("+100 XP");
  await award.getByRole("button", { name: "ИСПРАВИТЬ" }).click();
  const form = award.locator(".xp-correction-form");
  await form.getByLabel("СКОЛЬКО ОПЫТА ОТМЕНИТЬ").fill("40");
  await form.getByLabel("ПРИЧИНА").fill("Ошибочное начисление");
  await form.getByRole("button", { name: "СОХРАНИТЬ КОРРЕКТИРОВКУ" }).click();
  await expect(ledger.locator(".xp-ledger-entry").filter({ hasText: "КОРРЕКТИРОВКА ОПЫТА" }).first()).toContainText("-40 XP");
  await expect(award).toContainText("+100 XP");
  await award.getByRole("button", { name: "ИСПРАВИТЬ" }).click();
  await expect(award.locator(".xp-correction-form").getByLabel("СКОЛЬКО ОПЫТА ОТМЕНИТЬ")).toHaveValue("60");
});
