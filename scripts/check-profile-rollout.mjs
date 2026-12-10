import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { buildForVerification } from "./verification-build.mjs";

const { values } = parseArgs({ options: { legacy: { type: "string" }, season: { type: "string" } } });
const builds = {
  legacy: values.legacy ? resolve(values.legacy) : buildForVerification(),
  season: values.season ? resolve(values.season) : buildForVerification({ release: "season" }),
};
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
let release = "legacy";
let workerRelease = "legacy";
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = pathname === "/" ? "/index.html" : pathname;
  try {
    const body = await readFile(join(builds[file === "/asset-worker.js" ? workerRelease : release], file)).catch(error => {
      if (!file.startsWith("/assets/") || error.code !== "ENOENT") throw error;
      return readFile(join(builds[release === "legacy" ? "season" : "legacy"], file));
    });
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
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

try {
  const context = await browser.newContext({ viewport: { width: 1220, height: 720 } });
  const page = await context.newPage();
  page.setDefaultTimeout(75000);
  page.setDefaultNavigationTimeout(120000);
  const controlled = () => page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, {timeout: 60000});
  const raw = '{"economyVersion":1,"money":180000,"carId":"ae86","ownedCars":["ae86"],"upgrades":{"ae86":{"engine":1}}}';
  await page.addInitScript(raw => {
    if (!localStorage.getItem("delivery-drift-86-save-v2")) localStorage.setItem("delivery-drift-86-save-v2", raw);
  }, raw);

  const enter = async () => {
    console.log("Opening", release, "with", workerRelease, "worker");
    await page.goto(url, {waitUntil: "domcontentloaded"});
    await page.locator("#game-canvas").waitFor({state: "attached"});
    await page.locator("#startup-loading").waitFor({state: "hidden"});
    const weekly = page.locator('[data-a="event-dismiss"]');
    const title = page.getByRole("heading", { name: release === "legacy" ? "DELIVERY DRIFT 86" : "Delivery Drift", exact: true });
    await title.or(weekly).first().waitFor();
    if (release === "legacy" && await weekly.isVisible()) await weekly.click();
    await title.waitFor();
  };
  const snapshot = () => page.evaluate(() => new Promise((resolve, reject) => {
    const opening = indexedDB.open("delivery-drift-profile");
    opening.onblocked = () => reject(new Error("Blocked profile read"));
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      if (!db.objectStoreNames.contains("profiles")) { db.close(); reject(new Error("Missing initialized profiles store")); return; }
      const reading = db.transaction("profiles").objectStore("profiles").get("local");
      reading.onsuccess = () => { db.close(); resolve(reading.result); };
      reading.onerror = () => { db.close(); reject(reading.error); };
    };
  }));
  const buy = async id => {
    if (release === "season") await page.getByRole("button", { name: "Гараж", exact: true }).click();
    await page.locator('[data-a="cars"]').click();
    await page.locator(`[data-a="inspect:${id}"]`).click();
    await page.locator(`[data-a="buy:${id}"]`).dblclick({ delay: 0 });
    await page.locator(".garage-purchase button", { hasText: "Выбрана" }).waitFor();
  };

  await enter();
  await controlled();
  console.log("Compatible release controls the page");
  const before = await snapshot();
  assert.equal(before.wallet.legacyRub, 180000);
  assert.equal(before.garage.ownedById.ae86.tuning.engine, 1);

  release = "season";
  await enter();
  console.log("Season opened, buying Silvia");
  await buy("silvia");
  const season = await snapshot();
  workerRelease = "season";
  await controlled();
  await page.evaluate(async () => { const registration = await navigator.serviceWorker.getRegistration(); await registration.update(); });
  console.log("Season worker updated");
  assert.equal(season.wallet.legacyRub, 128000);
  assert.equal(season.garage.selectedCarId, "silvia");

  const second = await context.newPage();
  await second.goto(url, {waitUntil: "domcontentloaded"});
  await second.getByRole("heading", { name: "Игра открыта в другой вкладке" }).waitFor();
  await second.close();

  release = "legacy";
  await enter();
  await buy("350z");
  const rolledBack = await snapshot();
  assert.equal(rolledBack.wallet.legacyRub, 53000);
  assert.equal(rolledBack.garage.selectedCarId, "350z");

  release = "season";
  await enter();
  const after = await snapshot();
  assert.equal(after.profileId, before.profileId);
  assert.deepEqual(after.garage.ownedById.ae86.body, before.garage.ownedById.ae86.body);
  assert.deepEqual(after, rolledBack);
  assert.deepEqual(Object.keys(after.garage.ownedById).sort(), ["350z", "ae86", "silvia", "vaz2107turbo"]);
  assert.deepEqual(after.career, before.career);
  assert.equal(await page.evaluate(() => localStorage.getItem("delivery-drift-86-save-v2")), raw);
  console.log("Legacy → season → legacy → season preserved both purchases on one Chromium origin");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
