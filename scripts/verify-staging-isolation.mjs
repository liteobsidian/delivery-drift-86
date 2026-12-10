import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values } = parseArgs({ options: { dist: { type: "string" } } });
const dist = resolve(values.dist ?? "dist");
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
  const rootSave = JSON.stringify({ economyVersion: 1, money: 180000, deliveries: 17, weeklyEventWeek: "2026-12-07" });
  const firstSave = JSON.stringify({ economyVersion: 1, money: 94000, deliveries: 25 });
  await context.addInitScript(({ firstSlot, rootSave, firstSave }) => {
    // Rendering three live WebGL scenes in software can starve the browser
    // on CI. Keep initialization and asset loading, and skip only draw calls.
    for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
      WebGL2RenderingContext.prototype[method] = () => {};
    }
    if (localStorage.getItem("test-staging-seeded")) return;
    localStorage.setItem("test-staging-seeded", "1");
    localStorage.setItem("delivery-drift-86-save-v2", rootSave);
    localStorage.setItem(`delivery-drift-86-save-v1:${firstSlot}`, firstSave);
    localStorage.setItem("delivery-drift-86-records-v1", '{"tokyo:drift-trial:ae86":1700}');
    localStorage.setItem(`delivery-drift-86-records-v1:${firstSlot}`, '{"tokyo:drift-trial:ae86":2500}');
    localStorage.setItem("delivery-drift-86-weekly-v1", '{"week":"2026-11-23","completed":["2026-11-23-1"]}');
    localStorage.setItem(`delivery-drift-86-weekly-v1:${firstSlot}`, '{"week":"2026-11-30","completed":["2026-11-30-1"]}');
    localStorage.setItem("delivery-drift-86-weekly-event-v1", "2026-11-23");
    localStorage.setItem(`delivery-drift-86-weekly-event-v1:${firstSlot}`, "2026-12-07");
  }, { firstSlot: slots[1], rootSave, firstSave });

  const open = async slot => {
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    await page.clock.setFixedTime(new Date("2026-12-08T10:00:00Z"));
    await page.goto(origin + base(slot) + (slot === slots[2] ? "profile/history/" : ""));
    return page;
  };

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

  const weekly = page => page.locator('[data-a="event-dismiss"]');
  const sound = page => page.getByRole("switch", { name: /Звук/ });
  const ready = async (page, slot) => {
    await page.locator("#game-canvas").waitFor({ state: "attached" });
    await page.locator("#startup-loading").waitFor({ state: "hidden" });
    await page.locator(".home-box").waitFor();
    await worker(page, slot);
    console.log(`Ready at ${base(slot)}`);
  };

  const pages = [];
  for (const slot of slots) {
    const page = await open(slot);
    await ready(page, slot);
    pages.push(page);
  }
  const [prod, first, second] = pages;
  assert.equal(await weekly(prod).count(), 0);
  assert.equal(await weekly(first).count(), 0);
  await weekly(second).click();

  const locks = await prod.evaluate(async () => (await navigator.locks.query()).held.map(lock => lock.name));
  assert.deepEqual(locks.sort(), slots.map(slot => scoped(slot, "delivery-drift-86-career")).sort());
  const duplicate = await open(slots[1]);
  await duplicate.getByRole("heading", { name: "Игра открыта в другой вкладке" }).waitFor();
  await duplicate.close();

  const read = (page, key, slot) => page.evaluate(name => localStorage.getItem(name), scoped(slot, key));
  const readProfile = async (page, slot) => JSON.parse(await read(page, "delivery-drift-86-save-v2", slot));
  assert.equal(await read(prod, "delivery-drift-86-save-v2", ""), rootSave);
  assert.equal(await read(first, "delivery-drift-86-save-v2", slots[1]), null);
  const clean = await readProfile(second, slots[2]);
  assert.equal(clean.deliveries, 0);
  assert.deepEqual(clean.records, {});
  assert.deepEqual(clean.weeklyCompletions, {});

  for (const page of pages) await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await sound(prod).click();
  const afterProdWrite = await read(prod, "delivery-drift-86-save-v2", "");
  await sound(first).click();
  await sound(first).click();
  const afterFirstWrite = await read(first, "delivery-drift-86-save-v2", slots[1]);
  await sound(second).click();
  assert.equal(await read(prod, "delivery-drift-86-save-v2", ""), afterProdWrite);
  assert.equal(await read(first, "delivery-drift-86-save-v2", slots[1]), afterFirstWrite);
  assert.equal(await read(prod, "delivery-drift-86-save-v2-backup", ""), rootSave);
  assert.equal(await read(first, "delivery-drift-86-save-v2-backup", slots[1]), firstSave);
  assert.equal(await read(second, "delivery-drift-86-save-v2-backup", slots[2]), null);

  await Promise.all(pages.map(page => page.reload()));
  for (const [i, page] of pages.entries()) {
    await ready(page, slots[i]);
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
    assert.equal(await sound(page).getAttribute("aria-checked"), String(i === 1));
  }
  const profiles = await Promise.all(pages.map((page, i) => readProfile(page, slots[i])));
  assert.deepEqual(profiles.map(item => item.deliveries), [17, 25, 0]);
  assert.deepEqual(profiles.map(item => item.records["tokyo:drift-trial:ae86"]), [1700, 2500, undefined]);
  assert.deepEqual(profiles.map(item => item.weeklyCompletions), [
    { "2026-11-23": ["2026-11-23-1"] }, { "2026-11-30": ["2026-11-30-1"] }, {},
  ]);

  for (const slot of slots) {
    const paths = await prod.evaluate(async name => {
      const bucket = await caches.open(name);
      return (await bucket.keys()).map(({ url }) => new URL(url).pathname);
    }, scoped(slot, "delivery-drift-assets-v1"));
    assert(paths.length > 0);
    assert(paths.every(path => path.startsWith(base(slot) + "assets/")));
  }
  console.log("Production and both staging slots retained separate legacy saves, migrations, backups, locks and worker caches.");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
