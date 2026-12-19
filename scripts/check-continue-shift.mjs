// Exercise a returning player in isolated browser storage. Pass a deployed URL
// for a normal smoke test. Fault injection is limited to the local preview.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chromium, webkit } from "playwright";
import { graphicsArgs } from "./verification-graphics.mjs";

const live = process.argv[2];
const server = live ? undefined : await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
const target = live ?? `http://127.0.0.1:${server.httpServer.address().port}/`;
const apple = process.env.SEASON_BROWSER === "webkit";
let browser;
async function check(mode) {
  const page = await browser.newPage({
    viewport: { width: 844, height: 385 }, isMobile: true, hasTouch: true,
    serviceWorkers: live ? "allow" : "block",
  });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const button = name => page.getByRole("button", { name, exact: true });
  const read = () => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("delivery-drift-profile");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("profiles").objectStore("profiles").get("local");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { db.close(); resolve(request.result); };
    };
  }));
  let offline = mode === "offline";
  const downloads = [];
  if (!live) await page.route(/\/assets\/game-[\w-]+\.js(\?.*)?$/, route => {
    const url = new URL(route.request().url());
    downloads.push(url.search);
    if (offline || !url.searchParams.has("retry")) return route.fulfill({ status: 503, body: "Unavailable" });
    return route.continue();
  });
  await page.addInitScript(mode => {
    if (!localStorage.getItem("delivery-drift-86-save-v2")) {
      localStorage.setItem("delivery-drift-86-save-v2", JSON.stringify({
        economyVersion: 1, money: 385889920, carId: "supra-a90", deliveries: 64, mapId: "sochi",
        ownedCars: ["ae86", "subaru", "supra-a90"],
        upgrades: { "supra-a90": { engine: 3, tires: 3, suspension: 3, turbo: 3 } },
        vehicleLooks: { "supra-a90": { paint: "jade", rims: "te37", wrap: "none" } },
      }));
    }
    if (mode === "limited") {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, attrs) {
        if (type === "webgl2" && attrs?.antialias) return null;
        return get.apply(this, arguments);
      };
    }
  }, mode);

  await page.goto(target);
  await button("Начать смену").tap();
  await button("Пропустить сцену").tap();
  if (offline) {
    await button("Повторить").waitFor();
    await page.locator("#startup-loading").getByRole("button", { name:"К смене" }).tap();
  } else {
    await button("На старт").waitFor();
  }
  await page.reload();
  await button("Продолжить смену").waitFor();
  const before = await read();
  assert.equal(before.garage.selectedCarId, "supra-a90");
  assert.equal(before.garage.ownedById["supra-a90"].tuning.engine, 3);
  assert.equal(before.wallet.legacyRub, 385889920);
  assert.equal(before.story.choices["state:K-A"], "skipped");
  const started = await page.evaluate(() => performance.timeOrigin);
  downloads.length = 0;
  await button("Продолжить смену").tap();
  if (offline) {
    await button("Повторить").waitFor();
    assert.deepEqual(await read(), before);
    offline = false;
    await button("Повторить").tap();
  }
  await button("На старт").waitFor();
  await page.getByRole("heading", { name:"До открытия", exact:true }).waitFor();
  await page.getByText(/Машина · Toyota GR Supra A90/).waitFor();
  assert.equal(await page.evaluate(() => performance.timeOrigin), started);
  assert.deepEqual(await read(), before);
  if (!live) assert(downloads.some(search => search.includes("retry=")));
  if (process.env.SUPRA_SHOT) await page.screenshot({path: process.env.SUPRA_SHOT});
  assert.deepEqual(errors, []);
  console.log(mode, "K01 resumed with legacy garage, wallet, tuning and story intact");
  await page.close();
}
try {
  browser = await (apple ? webkit : chromium).launch(apple ? {} : {args:graphicsArgs});
  for (const mode of live ? ["deployed"] : ["offline","limited"]) await check(mode);
} finally {
  await browser?.close();
  await server?.close();
}
