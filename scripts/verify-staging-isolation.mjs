import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { buildForVerification } from "./verification-build.mjs";

const { values } = parseArgs({ options: { dist: { type: "string" } } });
const dist = values.dist ? resolve(values.dist) : buildForVerification({ release: "season" });
const index = await readFile(join(dist, "index.html"), "utf8");
assert.match(index, /<meta name="delivery-drift-staging" content="1"\s*\/?\s*>/);

const slots = ["", "v-" + "1".repeat(24), "v-" + "2".repeat(24)];
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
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
    const body = await readFile(join(dist, file));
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
    await page.goto(origin + base(slot) + (slot === slots[2] ? "profile/history/" : ""));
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

  await second.getByRole("button", { name: "Продолжить смену", exact: true }).click();
  await second.getByRole("button", { name: "На старт", exact: true }).click();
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
  console.log("Production and both staging slots retained separate profiles, locks, channels, attempts and worker caches.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
