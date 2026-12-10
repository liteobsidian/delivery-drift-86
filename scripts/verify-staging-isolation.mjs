import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { assertProductionBoundary } from "./verify-production-boundary.mjs";
import { buildForVerification } from "./verification-build.mjs";

const { values } = parseArgs({
  options: { dist: { type: "string" }, production: { type: "string" } },
});
const production = values.production ? resolve(values.production) : buildForVerification({ release: "season" });
const dist = values.dist ? resolve(values.dist) : buildForVerification({ release: "season", staging: true });
await assertProductionBoundary(production);
const rejected = spawnSync("bash", [
  fileURLToPath(new URL("./deploy-drift.sh", import.meta.url)), dist, "/unused-sftp-key",
], { encoding: "utf8" });
assert.equal(rejected.status, 1, rejected.stderr);
assert.match(rejected.stderr, /Production boundary (?:detected|rejected)/);

const index = await readFile(join(dist, "index.html"), "utf8");
assert.match(index, /<meta name="delivery-drift-staging-profile-tools" content="1"\s*\/?\s*>/);
assert.match(index, /<meta name="delivery-drift-staging" content="1"\s*\/?\s*>/);

const slots = ["", "v-" + "1".repeat(24), "v-" + "2".repeat(24)];
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const slot = /^\/stg\/(v-[0-9a-f]{24})\//.exec(pathname);
  const relative = slot ? pathname.slice(slot[0].length) : pathname.slice(1);
  // Mirror the same-origin vhost: a slot navigation falls back to its own
  // index, while missing asset requests always fail.
  const navigation = req.headers["sec-fetch-mode"] === "navigate";
  const file = !relative || (slot && navigation) ? "index.html" : relative;
  try {
    assert(!file.split("/").includes(".."));
    const artifact = slot || req.headers.host?.startsWith("localhost:") ? dist : production;
    const body = await readFile(join(artifact, file));
    res.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const base = slot => slot ? `/stg/${slot}/` : "/";
const scoped = (slot, key) => slot ? `${key}:${slot}` : key;
try {
  const context = await browser.newContext({ viewport: { width: 1100, height: 650 }, reducedMotion: "reduce" });
  await context.addInitScript(({ firstSlot }) => {
    const key = "delivery-drift-86-save-v2";
    const data = (money, deliveries) => JSON.stringify({ economyVersion: 1, money, deliveries });
    // The entire origin can see both entries. The second slot must ignore both.
    localStorage.setItem(key, data(180000, 17));
    localStorage.setItem(`${key}:${firstSlot}`, data(94000, 25));
    localStorage.setItem("VITE_STAGING_ADMIN", "1");
    window.VITE_STAGING_ADMIN = "1";
    window.profileChannels = [];
    window.BroadcastChannel = class extends BroadcastChannel {
      constructor(name) {
        super(name);
        window.profileChannels.push(name);
      }
    };
  }, { firstSlot: slots[1] });

  const open = async slot => {
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    // Launch a nested document URL directly before the slot has a worker.
    await page.goto(origin + base(slot) + (slot === slots[2] ? "profile/history/" : slot ? "" : "?staging=1&admin=1#admin"));
    return page;
  };

  const profile = async (page, slot) => page.evaluate(async name => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!(await indexedDB.databases()).some(db => db.name === name)) throw new Error(`Missing profile DB ${name}`);
    const db = await read(indexedDB.open(name));
    try {
      return await read(db.transaction("profiles").objectStore("profiles").get("local"));
    } finally {
      db.close();
    }
  }, scoped(slot, "delivery-drift-profile"));

  const worker = async (page, slot) => {
    const pathname = base(slot);
    await page.waitForFunction(path => {
      const current = navigator.serviceWorker.controller;
      return current && new URL(current.scriptURL).pathname === path;
    }, pathname + "asset-worker.js");
    const cache = scoped(slot, "delivery-drift-assets-v1");
    await page.waitForFunction(async ({ cache, pathname }) => {
      if (!(await caches.has(cache))) return false;
      const keys = await (await caches.open(cache)).keys();
      return keys.some(({ url }) => new URL(url).pathname.startsWith(pathname + "assets/"));
    }, { cache, pathname });
  };

  const ready = async (page, slot) => {
    await page.locator("#game-canvas").waitFor({ state: "attached" });
    await page.locator("#startup-loading").waitFor({ state: "hidden" });
    await worker(page, slot);
    const channel = scoped(slot, "delivery-drift-profile");
    assert.deepEqual(await page.evaluate(() => [...new Set(window.profileChannels)]), [channel]);
  };

  const pages = [];
  for (const slot of slots) {
    const page = await open(slot);
    await ready(page, slot);
    pages.push(page);
    console.log(`Ready at ${base(slot)}`);
  }
  const [prod, first, second] = pages;
  const profiles = await Promise.all(pages.map((page, i) => profile(page, slots[i])));
  assert.deepEqual(profiles.map(item => item.legacy?.deliveries ?? 0), [17, 25, 0]);
  assert.deepEqual(profiles.map(item => item.wallet.legacyRub), [180000, 94000, 0]);
  assert.equal(profiles[2].wallet.earnedRub, 8000);

  const locks = await prod.evaluate(async () => (await navigator.locks.query()).held.map(lock => lock.name));
  assert.deepEqual(locks.sort(), slots.map(slot => scoped(slot, "delivery-drift-86-career")).sort());
  const duplicate = await open(slots[1]);
  await duplicate.getByRole("heading", { name: "Игра открыта в другой вкладке" }).waitFor();
  await duplicate.close();

  const openSettings = async page => {
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
    await page.getByRole("heading", { name: "Настройки", exact: true }).waitFor();
  };
  const panel = page => page.getByRole("dialog", { name: "Управление тестовым профилем", exact: true });
  const trigger = page => page.getByRole("button", { name: "Админ-панель", exact: true });
  const absent = async page => {
    assert.equal(await trigger(page).count(), 0);
    assert.equal(await page.locator("dialog.staging-profile-tools").count(), 0);
  };
  const openAdmin = async page => {
    await trigger(page).click();
    await panel(page).waitFor();
  };
  await prod.evaluate(() => {
    const marker = document.createElement("meta");
    marker.name = "delivery-drift-staging-profile-tools";
    marker.content = "1";
    document.head.append(marker);
  });
  await openSettings(prod);
  await absent(prod);

  const firstProfile = await profile(first, slots[1]);
  await openSettings(first);
  const mobileLandscape = { width: 568, height: 320 };
  await first.setViewportSize(mobileLandscape);
  await openAdmin(first);
  await first.setViewportSize({ width: 390, height: 700 });
  const blocker = first.locator("#turn-phone");
  const modalBlocker = first.locator("#turn-phone:modal");
  await modalBlocker.waitFor();
  assert.equal(await first.evaluate(() =>
    !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#turn-phone")), true);
  await first.setViewportSize(mobileLandscape);
  await blocker.waitFor({ state: "hidden" });
  await modalBlocker.waitFor({ state: "detached" });
  await panel(first).waitFor();
  await first.keyboard.press("Escape");
  await panel(first).waitFor({ state: "hidden" });
  assert.equal(await trigger(first).evaluate(button => document.activeElement === button), true);
  await openAdmin(first);
  await panel(first).getByRole("button", { name: "Закрыть", exact: true }).click();
  await panel(first).waitFor({ state: "hidden" });
  assert.equal(await trigger(first).evaluate(button => document.activeElement === button), true);
  await openAdmin(first);
  const stage = panel(first).getByLabel("Этап карьеры", { exact: true });
  const money = panel(first).getByLabel("Баланс, ₽", { exact: true });
  await stage.selectOption("P03");
  const section = name => panel(first).getByRole("button", { name, exact: true });
  await section("Прогресс").click();
  const progress = panel(first).getByText("Открытые главы: 4 · Пройденные задания: 20", { exact: true });
  await progress.click();
  const nextProgressPage = section("Следующая страница заданий");
  while (await nextProgressPage.isEnabled()) await nextProgressPage.click();
  await panel(first).getByText("P01 · Западный съезд; P02 · Два экземпляра", { exact: true }).waitFor();
  await progress.click();
  await section("Смена").click();
  assert.equal(await stage.inputValue(), "P03");
  await money.fill("-1");
  await section("Гараж").click();
  const save = section("Применить");
  await save.click();
  assert.equal(await money.evaluate(control => control.validity.valid), false);
  assert.deepEqual(await profile(first, slots[1]), firstProfile);
  await money.fill("124500");
  await section("Гараж").click();
  const car = first.getByLabel("Nissan Silvia S15", { exact: true });
  assert.equal(await car.isChecked(), false);
  await car.check();
  await first.getByLabel("Текущая машина", { exact: true }).selectOption("silvia");
  await Promise.all([first.waitForEvent("framenavigated", frame => frame === first.mainFrame()), save.click()]);
  await first.setViewportSize({ width: 1100, height: 650 });
  await ready(first, slots[1]);
  const edited = await profile(first, slots[1]);
  assert.equal(edited.profileId, firstProfile.profileId);
  assert.equal(edited.revision, firstProfile.revision + 1);
  assert.deepEqual(edited.wallet, { legacyRub: 94000, earnedRub: 30500 });
  assert.equal(edited.career.invitationId, "P01");
  assert.deepEqual(edited.career.completedMissionIds.slice(-2), ["P01", "P02"]);
  assert.equal(edited.garage.selectedCarId, "silvia");
  assert.deepEqual(Object.keys(edited.garage.ownedById).sort(),
    [...Object.keys(firstProfile.garage.ownedById), "silvia"].sort());
  assert.deepEqual(edited.records, firstProfile.records);
  assert.deepEqual(await profile(prod, slots[0]), profiles[0]);
  assert.deepEqual(await profile(second, slots[2]), profiles[2]);
  await first.getByRole("button", { name: "Продолжить смену", exact: true }).click();
  await first.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
  await first.getByRole("heading", { name: "Вода по краю", exact: true }).waitFor();
  console.log("The staging panel opened P03, saved the balance and garage, and left both other saves intact.");

  const attemptKey = "delivery-drift:season-attempt";
  await second.getByRole("button", { name: "Начать смену", exact: true }).click();
  await second.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
  await second.getByRole("button", { name: "На старт", exact: true }).click();
  await second.locator(".hud[data-season]").waitFor();
  const attempt = await second.evaluate(key => sessionStorage.getItem(key), scoped(slots[2], attemptKey));
  assert.ok(attempt);
  // sessionStorage survives same-origin navigation in the same tab.
  await second.evaluate(key => sessionStorage.setItem(key, "prod-attempt"), attemptKey);
  await second.evaluate(key => sessionStorage.setItem(key, "first-attempt"), scoped(slots[1], attemptKey));
  assert.deepEqual(await second.evaluate(keys => keys.map(key => sessionStorage.getItem(key)),
    slots.map(slot => scoped(slot, attemptKey))), ["prod-attempt", "first-attempt", attempt]);
  await Promise.all(pages.map(page => page.reload()));
  for (const [i, page] of pages.entries()) {
    await ready(page, slots[i]);
    assert.equal((await profile(page, slots[i])).profileId, profiles[i].profileId);
  }
  assert.deepEqual(await second.evaluate(keys => keys.map(key => sessionStorage.getItem(key)),
    slots.map(slot => scoped(slot, attemptKey))), ["prod-attempt", "first-attempt", attempt]);
  const activeTicket = second.locator(".dispatch-active-attempt");
  await activeTicket.getByText("До открытия", { exact: true }).waitFor();
  await activeTicket.getByRole("button", { name: "Закрыть заезд", exact: true }).waitFor();
  for (const page of [prod, first]) {
    assert.equal(await page.locator(".dispatch-active-attempt").count(), 0);
  }

  await openSettings(second);
  await openAdmin(second);
  await second.getByLabel("Баланс, ₽", { exact: true }).fill("25000");
  await panel(second).getByRole("button", { name: "Применить", exact: true }).click();
  await second.getByText("Профиль изменился или заезд ещё открыт.", { exact: true }).waitFor();
  assert.equal((await profile(second, slots[2])).wallet.earnedRub, 8000);
  await panel(second).getByRole("button", { name: "Закрыть", exact: true }).click();
  await second.getByRole("button", { name: "Назад", exact: true }).click();
  await second.evaluate(key => sessionStorage.removeItem(key), scoped(slots[2], attemptKey));
  await activeTicket.getByRole("button", { name: "К старту", exact: true }).click();
  await second.locator(".hud[data-season]").waitFor();
  const resumed = await second.evaluate(keys => keys.map(key => sessionStorage.getItem(key)),
    slots.map(slot => scoped(slot, attemptKey)));
  assert.deepEqual(resumed.slice(0, 2), ["prod-attempt", "first-attempt"]);
  assert.ok(resumed[2] && resumed[2] !== attempt, "Only the resumed slot should receive a new attempt ID");

  // Activating and reloading either slot must leave earlier caches intact.
  for (const slot of slots) {
    const paths = await prod.evaluate(async name => {
      const bucket = await caches.open(name);
      return (await bucket.keys()).map(({ url }) => new URL(url).pathname);
    }, scoped(slot, "delivery-drift-assets-v1"));
    assert(paths.length > 0);
    assert(paths.every(path => path.startsWith(base(slot) + "assets/")));
  }
  await Promise.all(pages.map(page => page.close()));
  const unscoped = await context.newPage();
  unscoped.setDefaultTimeout(45000);
  await unscoped.goto(origin.replace("127.0.0.1", "localhost"));
  await ready(unscoped, slots[0]);
  await openSettings(unscoped);
  await absent(unscoped);
  console.log("Production and both staging slots retained separate profiles, locks, channels, attempts and worker caches.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
