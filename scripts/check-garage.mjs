import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const remote = process.argv[2];
const server = remote ? undefined : await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await server?.listen();
  const url = remote ?? `http://127.0.0.1:${server.httpServer.address().port}/`;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const key = "delivery-drift-86-save-v2";
  await page.addInitScript(key => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      money: 500, carId: "ae86", mapId: "tokyo", ownedCars: ["ae86"],
      rewardPuzzle: { races: 0, fragments: 5, available: false, paint: 0 },
      blueprints: { selected: "mesh", routes: { mesh: ["2026-11-30-1", "2026-11-30-2"] } },
    }));
  }, key);
  const control = action => page.locator(`[data-a="${action}"]`);
  const garage = async () => {
    const loading = page.locator("#startup-loading");
    const start = page.getByRole("button", { name: "Играть сейчас", exact: true });
    await loading.or(start).first().waitFor({ state: "attached" });
    await Promise.race([loading.waitFor({ state: "hidden" }), start.waitFor()]);
    if (await start.isVisible()) await start.tap();
    await loading.waitFor({ state: "hidden" });
    if (await control("event-dismiss").isVisible()) await control("event-dismiss").tap();
    await control("garage").tap();
    await control("part:appearance").tap();
  };
  const fit = () => page.locator(".pit-detail").evaluate(part => {
    const rect = part.getBoundingClientRect();
    return part.scrollWidth <= part.clientWidth + 1 && part.scrollHeight <= part.clientHeight + 1
      && [...part.querySelectorAll("button")].every(button => {
        const bounds = button.getBoundingClientRect();
        return bounds.bottom <= rect.bottom + 1 && bounds.top >= rect.top - 1;
      });
  });
  const picture = async option => {
    const image = control(option).locator("img");
    await image.waitFor();
    assert(await image.evaluate(image => image.decode().then(() => image.naturalWidth > 0)));
  };

  await page.goto(url);
  await garage();
  assert(await fit(), "480px style menu must fit");
  await control("paint-open").tap();
  assert.equal(await control("paint:red").locator("i").count(), 1);
  assert(await fit(), "Paint swatches must fit");
  await control("paint:red").tap();
  assert.equal(await control("paint:red").getAttribute("aria-pressed"), "true");
  await control("paint-back").tap();

  await control("livery-open").tap();
  await picture("livery:six-seven");
  assert(await fit(), "The livery cards must fit");
  await control("livery:six-seven").tap();
  await control("livery:six-seven").press("Escape");
  assert(await control("livery-open").evaluate(button => document.activeElement === button));

  await control("rims-open").tap();
  await picture("rims:mesh");
  assert(await fit(), "The wheel cards must fit");
  await control("rims:mesh").tap();
  assert.equal(await control("rims:mesh").getAttribute("aria-pressed"), "true");
  await control("rims-next").tap();
  await picture("rims:te37");
  await control("rims:te37").tap();
  assert.equal(await control("rims:te37").getAttribute("aria-pressed"), "true");
  await control("rims-back").tap();

  await page.reload();
  await garage();
  const savedLook = await page.evaluate(() => new Promise((resolve, reject) => {
    const opening = indexedDB.open("delivery-drift-profile");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const reading = db.transaction("profiles").objectStore("profiles").get("local");
      reading.onsuccess = () => { db.close(); resolve(reading.result.garage.looks.ae86); };
      reading.onerror = () => { db.close(); reject(reading.error); };
    };
  }));
  assert.deepEqual(savedLook, { paint: "red", wrap: "six-seven", rims: "te37" });
  await page.setViewportSize({ width: 568, height: 320 });
  await control("livery-open").tap();
  assert(await fit(), "568px style gallery must fit");
  if (process.env.GARAGE_SCREENSHOT) {
    await page.locator("[data-showroom-stage][data-model=ready]").waitFor();
    await control("livery:six-seven").locator("img").evaluate(image => image.decode());
    await page.screenshot({ path: process.env.GARAGE_SCREENSHOT });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  assert(await fit(), "Desktop style gallery must fit");
  assert.deepEqual(errors, []);
  console.log("Garage cards, compact layouts, focus and saved style passed.");
} finally {
  await browser?.close();
  await server?.close();
}
