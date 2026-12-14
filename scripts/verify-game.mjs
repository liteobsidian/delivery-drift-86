/**
 * verify-game.mjs — Playwright smoke self-check: serve dist → zero console errors → three-state screenshots →
 * **direction-mapping assertions** (directly targets the most frequent playtest defect). When changing the input
 * mapping you must sync the assertions here.
 *
 * Usage: npm run verify. Serves a temporary build with diagnostic hooks.
 *
 * Notes:
 * - The canvas is looked up by id — CANVAS_ID below must match the <canvas id="..."> that
 *   src/pages/Home.tsx renders. Rename it in one place and you must rename it in the other.
 * - Both WebGL and 2D canvases are supported: WebGL is read through readPixels (needs
 *   preserveDrawingBuffer), a 2D canvas through getImageData.
 * - Headless falls back to SwiftShader (software GL): it proves rendering/logic correctness only,
 *   never performance. Measure fps on a real GPU separately.
 * - Screenshots land in verification-shots/ (process files: review them, then delete the dir
 *   before delivery — the deliverable must not keep process artifacts).
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { buildForVerification } from "./verification-build.mjs";
import { graphicsArgs } from "./verification-graphics.mjs";
import { scaleMoney } from "../src/game/economy.ts";
import { formatCompactNumber } from "../src/game/number-format.ts";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// fileURLToPath, not URL.pathname: .pathname keeps percent-encoding, so a project living under a
// path with a space (or any non-ASCII character) would yield ".../My%20Games/app" and every
// existsSync() below would miss, reporting "no build output" for a build that is right there.
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DIST = buildForVerification();
const modelFiles = (await readdir(join(DIST, "assets"))).filter(name => name.endsWith(".glb"));
if (!modelFiles.length) throw new Error("The verification build has no GLB models");
for (const name of modelFiles) {
  const glb = await readFile(join(DIST, "assets", name));
  const json = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  if (!json.extensionsRequired?.includes("EXT_meshopt_compression")) {
    throw new Error(`The verification build served a GLB without Meshopt compression: ${name}`);
  }
}
const SHOTS = join(ROOT, "verification-shots");
mkdirSync(SHOTS, { recursive: true });

// Must match <canvas id="..."> in src/pages/Home.tsx. Change both together.
const CANVAS_ID = "game-canvas";

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".wasm": "application/wasm" };

const assetRequests = [];
let releaseHero;
const heroGate = new Promise(resolve => { releaseHero = resolve; });
const server = createServer(async (req, res) => {
  try {
    const pathname = req.url.split("?")[0];
    if (pathname.startsWith("/assets/")) assetRequests.push(pathname);
    if (/\/ae86-[^/]+\.glb$/.test(pathname)) await heroGate;
    const raw = pathname === "/" ? "/index.html" : pathname;
    // Decode: request paths are percent-encoded, so an asset named "level 1.png" arrives as
    // "level%201.png" and would 404 (surfacing later as a bogus console-error failure).
    let path;
    try { path = decodeURIComponent(raw); } catch { path = raw; }
    const file = resolve(DIST, "." + path);
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});

const fail = (msg) => { console.error("VERIFY FAIL:", msg); server.close(); process.exit(1); };

async function waitForRaceStart(page) {
  await page.waitForFunction(() => {
    const debug = window.__gameDebug;
    return debug.screen() === "playing" && debug.modeState().elapsed > 0;
  });
}

await new Promise((r) => server.listen(0, r));
const port = server.address().port;
// prefer the playwright-bundled browser; fall back to system chrome (CHROMIUM_PATH overrides)
const CANDIDATES = [
  process.env.CHROMIUM_PATH,
  "/opt/gchrome/opt/google/chrome/chrome",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].filter(Boolean);
let browser;
for (const exe of [null, ...CANDIDATES]) {
  try {
    browser = await chromium.launch(exe
      ? { executablePath: exe, args: ["--no-sandbox", "--disable-gpu-sandbox", ...graphicsArgs] }
      : { args: graphicsArgs });
    break;
  } catch { /* try the next one */ }
}
if (!browser) fail("no usable browser found (playwright bundled/chrome/chromium all unavailable)");
// SwiftShader rasterizes on the CPU. Keep the same CSS viewports and
// exercise WebGL at half resolution on software-only runners.
const renderOptions = { deviceScaleFactor: process.env.DD86_NATIVE_GPU === "1" ? 1 : 0.5 };
const page = await browser.newPage({ ...renderOptions, viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => {
  // A legacy save has no mapId; the migration must keep the original city.
  localStorage.setItem("delivery-drift-86-save-v1", JSON.stringify({
    money: 500, deliveries: 0, carId: "ae86", ownedCars: ["ae86"], upgrades: {},
  }));
});

const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));

let releaseBundle;
const bundleGate = new Promise((resolve) => { releaseBundle = resolve; });
await page.route("**/assets/index-*.js", async (route) => { await bundleGate; await route.continue(); });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "commit" });
const loadingScreen = page.locator("#startup-loading");
await loadingScreen.waitFor();
if (await page.locator("#startup-progress").getAttribute("value") !== null) fail("The startup screen invented progress before the game bundle loaded");
releaseBundle();
await page.waitForFunction(() => {
  const progress = document.querySelector("#startup-progress");
  return progress.hasAttribute("value") && progress.max === 1 && progress.value === 0;
});
if (!(await loadingScreen.isVisible()) || !(await page.locator("#game-root").evaluate((root) => root.inert)) ||
    await page.evaluate(() => window.__GAME_READY__ === true)) fail("The title screen opened before all startup models were ready");
await page.screenshot({ path: join(SHOTS, "01-loading.png") });
releaseHero();
await loadingScreen.waitFor({ state: "hidden" });
await page.waitForLoadState("networkidle");
if (!(await page.evaluate(() => window.__GAME_READY__ && window.__gameDebug.showroom().detailed))) fail("The loader closed before the detailed title frame was rendered");
const carsRequested = () => assetRequests.filter(path => path.endsWith(".glb"));
const [heroURL] = carsRequested();
if (carsRequested().length !== 1 || !heroURL.includes("/ae86-")) fail("Cold menu requested unused vehicles");
if (await page.evaluate(() => window.__gameDebug.worldCacheSize()) !== 0) fail("Menu built a city before entering a race");
await page.waitForFunction(async url => {
  const cache = await caches.open("delivery-drift-assets-v1");
  return !!(await cache.match(url)) && (await cache.keys()).some(key => /\/main-.*\.js$/.test(key.url));
}, heroURL);
const firstRequestCount = assetRequests.length;
await page.reload({ waitUntil: "networkidle" });
await loadingScreen.waitFor({ state: "hidden" });
const warmRequests = assetRequests.slice(firstRequestCount);
if (warmRequests.some(url => !/\/index-.*\.js$/.test(url)) ||
    !(await page.evaluate(() => window.__gameDebug.showroom().detailed))) fail("Warm menu fetched cached assets: " + warmRequests);
// Only an older fingerprint is present for the hero. All other assets remain valid.
await page.evaluate(async url => {
  const cache = await caches.open("delivery-drift-assets-v1");
  await cache.put("/assets/ae86-previous.glb", new Response("previous version"));
  await cache.delete(url);
}, heroURL);
const beforeRefresh = assetRequests.length;
await page.reload({ waitUntil: "networkidle" });
await loadingScreen.waitFor({ state: "hidden" });
const refreshed = assetRequests.slice(beforeRefresh).filter(url => !/\/index-.*\.js$/.test(url));
if (refreshed.length !== 1 || refreshed[0] !== heroURL ||
    !(await page.evaluate(() => window.__gameDebug.showroom().detailed))) fail("Changed model was not refreshed individually: " + refreshed);
if (!(await page.locator('[data-a="event-dismiss"]').isVisible())) fail("Weekly event was not promoted on startup");
if (!(await page.locator('[data-a="event-start"]').isVisible())) fail("Weekly event popup has no start action");
await page.locator('[data-a="event-dismiss"]').click();
if (await page.locator('[data-a="event-dismiss"]').count()) fail("Weekly event popup did not dismiss");
await page.evaluate(() => window.__gameDebug?.exitMode?.());
if (await page.locator('[data-a="event-dismiss"]').count()) fail("Dismissed weekly event reappeared in the same week");
await page.waitForFunction(() => window.__gameDebug.showroom().state === "ready");
await page.locator('[data-a="cars"]').click();
const openCars = page.locator(".garage-roster button[data-a^='inspect:']");
if (await openCars.count() !== 13 || await openCars.first().getAttribute("data-a") !== "inspect:vaz2107turbo") {
  fail("The garage did not list the 13 cars in purchase order");
}
const cardWidths = await page.locator(".garage-roster .garage-tab")
  .evaluateAll(cards => cards.map(card => card.getBoundingClientRect().width));
if (Math.max(...cardWidths) - Math.min(...cardWidths) > 1) {
  fail("The garage cards do not share the same width");
}
await page.locator('[data-a="inspect:350z"]').press("Enter");
await page.locator('[data-showroom-stage][data-car="350z"][data-model="ready"]').waitFor();
if (!(await page.locator('[data-a="buy:350z"]').isDisabled()) ||
    !(await page.locator(".garage-detail").getByText(/Предыдущая машина · Nissan Silvia/).isVisible())) {
  fail("The garage let an AE86 owner skip the Silvia or omitted the required car");
}
await page.locator('[data-a="inspect:ae86"]').click();
await page.locator('[data-showroom-stage][data-car="ae86"][data-model="ready"]').waitFor();
await page.locator('[data-a="back"]').click();
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="back"]').click();
await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const restoredTitle = await page.evaluate(() => window.__gameDebug.showroom());
if (restoredTitle.key !== "ae86" || !restoredTitle.detailed || restoredTitle.state !== "ready") {
  fail("Returning to the title screen replaced the detailed model");
}
await page.setViewportSize({ width: 568, height: 320 });
await page.locator('[data-a="garage"]').click();
await page.locator('[data-a="part:appearance"]').click();
const workshopCar = page.locator('[data-showroom-stage][data-model="ready"]');
await workshopCar.waitFor();
const workshopAngle = await page.evaluate(() => window.__gameDebug.showroom().angle);
await workshopCar.press("ArrowRight");
const inspectedAngle = await page.evaluate(() => window.__gameDebug.showroom().angle);
if (Math.abs(inspectedAngle - workshopAngle - .32) > .001) fail("The workshop car did not rotate from the keyboard");
const liveryOpen = page.locator('[data-a="livery-open"]');
await liveryOpen.press("Enter");
const sixSeven = page.locator('[data-a="livery:six-seven"]');
await sixSeven.press("Enter");
if (await page.evaluate(() => window.__gameDebug.showroom().angle) !== inspectedAngle) fail("Changing the livery reset the inspection angle");
if (await sixSeven.getAttribute("aria-pressed") !== "true" || !(await page.locator(".pit-detail").evaluate(el =>
  el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1))) fail("The small livery picker did not fit or select Six Seven");
await page.locator('[data-a="livery:none"]').press("Enter");
await page.locator('[data-a="livery:none"]').press("Escape");
if (!(await liveryOpen.evaluate(button => document.activeElement === button))) fail("Leaving the livery picker lost keyboard focus");
await page.locator('.pit-head [data-a="back"]').click();
await page.setViewportSize({ width: 1280, height: 720 });
const eventPage = await browser.newPage({ ...renderOptions, viewport: { width: 1280, height: 720 } });
eventPage.setDefaultTimeout(90000);
await eventPage.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
await eventPage.locator('[data-a="event-start"]').waitFor({ state: "visible" });
await eventPage.screenshot({ path: join(SHOTS, "02-weekly-event.png") });
await eventPage.locator('[data-a="event-start"]').click();
await eventPage.locator('[data-a="tut-ok"]').click();
if (await eventPage.evaluate(() => window.__gameDebug?.screen?.()) !== "playing") fail("Weekly event start action did not start its route");
if (!(await eventPage.evaluate(() => window.__gameDebug?.weeklyEventSeen?.()))) fail("Starting the weekly event did not record it as seen");
await eventPage.evaluate(() => window.__gameDebug.completeWeeklyBoardForTest());
await eventPage.reload({ waitUntil: "networkidle" });
if (await eventPage.locator('[data-a="event-start"]').count()) fail("Weekly event offered a replay after all routes were completed");
await eventPage.evaluate(() => window.__gameDebug.setDeliveriesForTest(8));
const beforeTestDrive = await eventPage.evaluate(async () => JSON.stringify(await window.__gameDebug.savedProfile()));
await eventPage.locator('[data-a="cars"]').click();
await eventPage.locator('[data-a="inspect:supra"]').click();
await eventPage.locator('[data-a="test-drive"]').click();
const testDriveHelp = eventPage.locator('dialog[open] [data-a="tut-ok"]');
if (await testDriveHelp.isVisible()) await testDriveHelp.click();
await waitForRaceStart(eventPage);
if (await eventPage.evaluate(() => window.__gameDebug.practice()?.car) !== "supra") fail("The showroom tested the player's car instead of the selected Supra");
await eventPage.evaluate(() => window.__gameDebug.setElapsedForTest(19.99));
await eventPage.locator('[data-a="test-drive-return"]').click();
if (await eventPage.locator('[data-a="inspect:supra"]').getAttribute("aria-pressed") !== "true" ||
    await eventPage.evaluate(async () => JSON.stringify(await window.__gameDebug.savedProfile())) !== beforeTestDrive) {
  fail("Test drive lost the showroom selection or changed the save");
}
await eventPage.close();
// The page boots through a React shell (src/main.tsx -> src/App.tsx -> src/pages/Home.tsx),
// so the canvas only exists after the first effect runs: wait for the readiness flag the game
// raises on its first rendered frame, then fall back to a fixed delay if it never appears.
await page
  .waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 8000 })
  .catch(() => console.warn("WARN: window.__GAME_READY__ never turned true — falling back to a fixed wait (raise the flag in src/game/boot.ts)"));
await page.waitForTimeout(1200);

// Home leads into a focused mode picker, then a progressive map picker.
const defaultMap = await page.evaluate(() => window.__gameDebug?.mapId?.());
if (defaultMap !== "tokyo") fail("A legacy save did not default to Neon Tokyo");
const hasRoadProbe = await page.evaluate(() => typeof window.__gameDebug?.roadProbe === "function");
if (!hasRoadProbe) fail("World is not exposing the authored road query for verification");
if (await page.locator('[data-a="drift-trial"]').count()) fail("Activity modes still clutter the home screen");
if (await page.locator('[data-a="records"]').count()) fail("Records are still a top-level home button");
await page.screenshot({ path: join(SHOTS, "02-home-desktop.png") });
await page.setViewportSize({ width: 390, height: 844 });
await page.locator("#turn-phone:modal").waitFor();
await page.screenshot({ path: join(SHOTS, "03-home-mobile.png") });
await page.setViewportSize({ width: 1280, height: 720 });
await page.locator('[data-a="play"]').click();
for (const mode of ["delivery", "drift-trial", "time-attack", "radio-silence"]) {
  if (await page.locator(`[data-a="activity:${mode}"]`).count() !== 1) fail(`Activity picker is missing ${mode}`);
}
await page.waitForLoadState("networkidle");
const trackRequestStart = assetRequests.length;
await page.locator('[data-a="activity:delivery"]').click();
const trackCards = page.locator(".race-track");
if (await trackCards.count() !== 5 || await page.locator(".track-art img").count() !== 1) fail("Locked tracks revealed their previews");
await page.waitForFunction(() => {
  const image = document.querySelector(".track-art img");
  return image?.complete && image.naturalWidth === 768 && image.naturalHeight === 340;
});
const trackHtml = await page.locator(".race-track-strip").innerHTML();
if (/yokohama|Ёкохама|Петербург|Казань|Сочи/i.test(trackHtml)) fail("Locked track identities leaked into the track picker");
const lockedLocation = page.getByRole("button", { name: "Закрытая локация" });
if (await lockedLocation.count() !== 1 || await trackCards.locator('button, summary, [tabindex="0"]').count() !== 1) {
  fail("More than one locked track has an inspection control");
}
await lockedLocation.press("Enter");
if (!(await page.getByText("Пройди этап 3", { exact: true }).isVisible())) fail("The next track did not explain how to unlock it");
if (assetRequests.slice(trackRequestStart).some(path => /\/(yokohama|spb|kazan|sochi)-[^/]+\.webp$/.test(path))) fail("Locked tracks requested a preview");
await page.screenshot({ path: join(SHOTS, "04-tracks-locked.png") });
await page.locator('[data-a="map:tokyo"]').press("Space");
const firstTutorial = page.locator("dialog.tutorial[open]");
if (!(await firstTutorial.getByText(/WASD/).isVisible())) fail("Desktop tutorial did not show keyboard controls");
const raceCountdown = page.locator(".race-countdown");
const tutorialTick = await page.evaluate(() => window.__gameDebug.ticks());
await page.waitForFunction((tick) => window.__gameDebug.ticks() > tick + 8, tutorialTick);
if (await raceCountdown.isVisible() || (await page.evaluate(() => window.__gameDebug.modeState().elapsed)) !== 0) {
  fail("The race countdown did not wait for the tutorial");
}
const countdownTrace = await page.evaluateHandle(() => {
  const overlay = document.querySelector(".race-countdown");
  const digit = overlay.querySelector(".race-countdown-digit");
  const startPosition = JSON.stringify(window.__gameProbe());
  const trace = { digits: [], frozen: true };
  requestAnimationFrame(function sample() {
    const elapsed = window.__gameDebug.modeState().elapsed;
    if (!overlay.hidden) {
      const current = digit.textContent.trim();
      if (trace.digits.at(-1) !== current) trace.digits.push(current);
      if (elapsed !== 0 || JSON.stringify(window.__gameProbe()) !== startPosition) trace.frozen = false;
    } else if (trace.digits.length || elapsed > 0) {
      return;
    }
    requestAnimationFrame(sample);
  });
  return trace;
});
await firstTutorial.locator('[data-a="tut-ok"]').press("Space");
await page.keyboard.down("KeyW");
try {
  await waitForRaceStart(page);
} finally {
  await page.keyboard.up("KeyW");
}
const countdownResult = await countdownTrace.jsonValue();
await countdownTrace.dispose();
if (countdownResult.digits.join(",") !== "3,2,1" || await raceCountdown.isVisible()) {
  fail(`Expected a 3, 2, 1 countdown that clears at the start, saw ${JSON.stringify(countdownResult.digits)}`);
}
if (!countdownResult.frozen) fail("The car moved or the race timer advanced during the countdown");
if (await page.evaluate(() => window.__gameDebug?.mapId?.()) !== "tokyo") fail("Neon Tokyo could not be selected");
if (await page.evaluate(() => window.__gameDebug?.portVisuals?.())) fail("Port-only props leaked into Neon Tokyo");
if (await page.evaluate(() => window.__gameDebug?.screen?.()) !== "playing") fail("Choosing a map did not start the selected delivery");
if (!(await page.locator(".hud-navigation").isVisible())) fail("Delivery has no route arrow");
const tokyoBuildingCount = await page.evaluate(() => window.__gameDebug.cityBuildingCount());
if (tokyoBuildingCount < 350) fail(`Tokyo's generated building infill is sparse: ${tokyoBuildingCount} sites`);
const tokyoTraffic = await page.evaluate(() => window.__gameDebug.trafficPos());
if (tokyoTraffic.length < 6 || tokyoTraffic.length > 10 || (await page.evaluate((cars) => cars.some((car) => !window.__gameDebug.roadProbe(car.x, car.z).onRoad), tokyoTraffic))) fail("Tokyo NPC traffic is missing, overcrowded, or off its authored roads");
if (tokyoTraffic.some((a, i) => tokyoTraffic.slice(i + 1).some((b) => {
  if (a.routeIndex !== b.routeIndex || a.dir !== b.dir) return false;
  const delta = Math.abs(a.progress - b.progress);
  return Math.min(delta, a.routeLength - delta) < 16;
}))) fail("Tokyo NPCs are packed too tightly in one lane");
const tokyoLayout = await page.evaluate(() => window.__gameDebug.layoutSnapshot());
if (!tokyoLayout.signals.length || (await page.evaluate((signals) => signals.some((point) => !window.__gameDebug.roadProbe(point.x, point.z).onRoad), tokyoLayout.signals))) fail("Tokyo signal junctions are not on authored roads");
await page.waitForTimeout(700);
async function verifyRoadside(page, ids) {
  for (const id of ids) {
    await page.waitForFunction(id => {
      const debug = window.__gameDebug;
      const figure = debug.scene.getObjectByName("roadside-" + id);
      return figure?.material.map.image?.width && !debug.roadProbe(figure.position.x, figure.position.z).onRoad;
    }, id);
    const frame = await page.evaluate(id =>
      window.__gameDebug.scene.getObjectByName("roadside-" + id).material.map.offset.toArray(), id);
    await page.waitForFunction(([id, x, y]) => {
      const offset = window.__gameDebug.scene.getObjectByName("roadside-" + id).material.map.offset;
      return offset.x !== x || offset.y !== y;
    }, [id, ...frame]);
  }
}
const outerLanesClear = await page.evaluate(() => {
  const d = window.__gameDebug;
  const wall = d.scene.getObjectByName("city-perimeter");
  const b = d.roadProbe(0, 0).bounds;
  return wall?.children.length === 4 && [-1, 1].every(sign =>
    [[sign * 177.5, 29], [29, sign * 177.5]].every(([x,z]) => {
      const p = d.resolveBoundary(x,z);
      return p.x === x && p.z === z && d.roadProbe(x,z).onRoad;
    })) && d.resolveBoundary(b.maxX + 5, 29).x === b.maxX - 1;
});
if (!outerLanesClear) fail("An outer Tokyo lane is blocked or its concrete perimeter disagrees with collision");
await verifyRoadside(page, [0, 1]);
await page.screenshot({ path: join(SHOTS, "06-tokyo-network.png") });
await page.evaluate(() => window.__gameDebug?.exitMode?.());
await page.evaluate(() => window.__gameDebug?.setLegacyMapsForTest(["yokohama", "kazan"]));
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:delivery"]').click();
if (await page.locator('[data-a="map:kazan"]').isDisabled()) fail("A later legacy map was blocked by an earlier locked map");
await page.getByRole("button", { name: "Закрытая локация" }).click();
if (!(await page.getByText("Пройди этап 6", { exact: true }).isVisible())) fail("Legacy maps did not advance the next track requirement");
await page.locator('[data-a="map:yokohama"]').click();
const selectedMap = await page.evaluate(() => window.__gameDebug?.mapId?.());
if (selectedMap !== "yokohama") fail("Selecting Yokohama did not switch the active map");
const yokohamaBuildingCount = await page.evaluate(() => window.__gameDebug.cityBuildingCount());
if (yokohamaBuildingCount < 350) fail(`Yokohama's generated industrial infill is sparse: ${yokohamaBuildingCount} sites`);
const yokohamaPortScene = await page.evaluate(() => window.__gameDebug?.portVisuals?.());
if (
  !yokohamaPortScene || typeof yokohamaPortScene !== "object" ||
  yokohamaPortScene.interiorWater < 1 ||
  yokohamaPortScene.warehouses < 3 ||
  yokohamaPortScene.containerStacks < 3 ||
  yokohamaPortScene.containerInstances < 24 ||
  yokohamaPortScene.gantryCranes < 2 ||
  yokohamaPortScene.piers < 1 ||
  yokohamaPortScene.cargoShips < 1 ||
  yokohamaPortScene.tankFarms < 1
) fail(`Yokohama's harbor water or port facilities were not rendered: ${JSON.stringify(yokohamaPortScene)}`);
const yokohamaTraffic = await page.evaluate(() => window.__gameDebug.trafficPos());
if (yokohamaTraffic.length < 6 || yokohamaTraffic.length > 10 || (await page.evaluate((cars) => cars.some((car) => !window.__gameDebug.roadProbe(car.x, car.z).onRoad), yokohamaTraffic))) fail("Yokohama NPC traffic is missing, overcrowded, or off its authored roads");
if (yokohamaTraffic.some((a, i) => yokohamaTraffic.slice(i + 1).some((b) => {
  if (a.routeIndex !== b.routeIndex || a.dir !== b.dir) return false;
  const delta = Math.abs(a.progress - b.progress);
  return Math.min(delta, a.routeLength - delta) < 16;
}))) fail("Yokohama NPCs are packed too tightly in one lane");
const yokohamaLayout = await page.evaluate(() => window.__gameDebug.layoutSnapshot());
if (!yokohamaLayout.signals.length || (await page.evaluate((signals) => signals.some((point) => !window.__gameDebug.roadProbe(point.x, point.z).onRoad), yokohamaLayout.signals))) fail("Yokohama signal junctions are not on authored roads");
const layoutSignature = (layout) => JSON.stringify(layout.roads.map(({ id, points }) => [id, points]));
if (layoutSignature(tokyoLayout) === layoutSignature(yokohamaLayout)) fail("Tokyo and Yokohama minimap road topologies are identical");
await waitForRaceStart(page);
await page.screenshot({ path: join(SHOTS, "07-yokohama-network.png") });
// Inspect the port props from a normal approach road, at the same following-camera height as play.
await page.evaluate(() => window.__gameDebug.teleport(45, 47, 0));
await page.waitForTimeout(900);
await page.screenshot({ path: join(SHOTS, "08-yokohama-quay.png") });
const savedMap = await page.evaluate(async () => (await window.__gameDebug.savedProfile() ?? {}).mapId);
if (savedMap !== "yokohama") fail("The selected map was not saved to the player profile");
await page.evaluate(() => window.__gameDebug?.exitMode?.());
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:delivery"]').click();
await page.locator('[data-a="map:tokyo"]').click();
if (await page.evaluate(() => window.__gameDebug?.mapId?.()) !== "tokyo") fail("Switching back to Tokyo did not rebuild the city");
if (await page.evaluate(() => window.__gameDebug?.portVisuals?.())) fail("Port props remained after switching back to Tokyo");
await page.evaluate(() => window.__gameDebug?.exitMode?.());
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:delivery"]').click();
await page.locator('[data-a="map:yokohama"]').click();
if (await page.evaluate(() => window.__gameDebug?.mapId?.()) !== "yokohama") fail("Yokohama could not be reselected after returning to Tokyo");
const hasEventState = await page.evaluate(() => typeof window.__gameDebug?.weeklyEventSeen === "function" && typeof window.__gameDebug?.markWeeklyEventSeen === "function");
if (!hasEventState) fail("Weekly event seen state helpers are missing");
await page.evaluate(() => window.__gameDebug.markWeeklyEventSeen("2026-11-16T12:00:00Z"));
if (!(await page.evaluate(() => window.__gameDebug.weeklyEventSeen("2026-11-17T12:00:00Z")))) fail("Weekly event dismissal was not kept for the same UTC week");
if (await page.evaluate(() => window.__gameDebug.weeklyEventSeen("2026-11-23T00:00:00Z"))) fail("Weekly event dismissal leaked into the next UTC week");
await page.evaluate(() => window.__gameDebug.markWeeklyEventSeen());
const weeklyIds = await page.evaluate(() => window.__gameDebug?.weekly?.());
if (!Array.isArray(weeklyIds) || weeklyIds.length !== 3) fail("The weekly route set is missing");
const routeData = await page.evaluate(() => window.__gameDebug?.weeklyRoutes?.());
if (!(await page.evaluate((routes) => routes.every((route) => window.__gameDebug.roadProbe(route.dest.x, route.dest.z).onRoad), routeData))) fail("A weekly route destination is outside the authored road network");
if (await page.evaluate(() => window.__gameDebug?.weekKey?.("2026-11-15T23:59:00Z")) !== "2026-11-09") fail("UTC weekly key changed before Monday");
if (await page.evaluate(() => window.__gameDebug?.weekKey?.("2026-11-16T00:00:00Z")) !== "2026-11-16") fail("UTC weekly key did not rotate on Monday");
await page.evaluate(() => window.__gameDebug?.exitMode?.());
await page.locator('[data-a="profile"]').click();
if (!(await page.getByRole("button", { name: "Недельные маршруты" }).isVisible())) fail("The records and weekly routes screen did not open");
await page.screenshot({ path: join(SHOTS, "05-profile.png") });
await page.setViewportSize({ width: 568, height: 320 });
await page.locator('[data-a="achievements"]').click();
const shelf = page.locator(".dh-scroll:visible").last();
if (!(await shelf.evaluate(el => {
  el.scrollTop = 100;
  return el.scrollTop > 0 && document.scrollingElement.scrollTop === 0;
}))) fail("Scrolling the trophy collection moved the whole screen");
const shelfBack = page.locator('.dh-back');
if (!(await shelfBack.evaluate(el => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
}))) fail("Scrolling trophies covered the back button");
await shelfBack.click();
await page.setViewportSize({ width: 1280, height: 720 });
await page.locator('[data-a="weekly-tab"]').click();
await page.locator('[data-a="weekly:0"]').click();
await waitForRaceStart(page);
await page.evaluate(() => window.__gameDebug?.finishWeekly?.());
if ((await page.evaluate(() => window.__gameDebug?.weeklyProgress?.()?.completed?.length)) !== 1) fail("Completing a weekly route was not saved");
if (await page.locator('.finish-puzzle').count()) fail("The puzzle appeared after the first race");
await page.locator('[data-a="menu"]').click();
await page.locator('[data-a="profile"]').click();
await page.locator('[data-a="weekly-tab"]').click();
await page.locator('[data-a="weekly:0"]').click();
await waitForRaceStart(page);
await page.evaluate(() => window.__gameDebug?.finishWeekly?.());
if ((await page.evaluate(() => window.__gameDebug?.weeklyProgress?.()?.completed?.length)) !== 1) fail("Replaying a weekly route changed completed route progress");
if (await page.locator('.finish-puzzle').count()) fail("The puzzle appeared after the second race");
await page.locator('[data-a="menu"]').click();
await page.locator('[data-a="profile"]').click();
if (!(await page.evaluate(async () => Object.keys(((await window.__gameDebug.savedProfile() ?? {}).records ?? {})).some((key) => key.includes(":delivery:"))))) fail("Delivery personal records were not saved");
await page.locator('[data-a="back"]').click();
await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
if (Math.abs(await page.evaluate(() => window.__gameDebug.showroom().angle) - restoredTitle.angle) > .0001)
  fail("The parked title car inherited another screen's rotation");


// Both short modes can start, complete, and be replayed without counting as deliveries.
await page.evaluate(() => window.__gameDebug?.setDeliveriesForTest?.(0));
for (const [mode, label] of [["drift-trial", "DRIFT TRIAL"], ["time-attack", "TIME ATTACK"]]) {
  const before = await page.evaluate(async () => (await window.__gameDebug.savedProfile() ?? {}));
  await page.locator('[data-a="play"]').click();
  if (mode === "drift-trial") await page.screenshot({ path: join(SHOTS, "mode-picker.png") });
  await page.locator(`[data-a="activity:${mode}"]`).click();
  await page.locator('[data-a="map:tokyo"]').click();
  if (await page.evaluate(() => window.__gameDebug?.mode?.()) !== mode) fail(`${label} did not start`);
  const modeState = await page.evaluate(() => window.__gameDebug?.modeState?.());
  if (await page.locator(".hud-cargo").isVisible()) fail(`${label} still shows irrelevant cargo damage`);
  if ((await page.evaluate(() => window.__gameDebug.destinationVisible())) !== (mode === "time-attack")) fail(`${label} showed the wrong destination marker`);
  if ((await page.locator(".hud-navigation").isVisible()) !== (mode === "time-attack")) fail(`${label} showed the wrong route arrow state`);
  if ((await page.locator(".hud-combo").isVisible()) !== (mode === "drift-trial")) fail(`${label} showed the wrong drift panel state`);
  if (mode === "time-attack" && !(await page.locator(".hud-route-distance").filter({ hasText: /^\d+ м$/ }).count())) {
    fail("The route arrow did not show distance to the next gate");
  }
  const tutorial = page.locator("dialog.tutorial[open]");
  if (!(await tutorial.isVisible())) fail(`${label} did not show its own tutorial`);
  if (/груз|красн.{0,10}сигнал|штраф/i.test(await tutorial.textContent() ?? "")) fail(`${label} still shows delivery-only hints`);
  if (modeState.elapsed !== 0) fail(`${label} timer advanced while the tutorial was open`);
  await tutorial.locator('[data-a="tut-ok"]').click();
  await waitForRaceStart(page);
  await page.screenshot({ path: join(SHOTS, `mode-${mode}-hud.png`) });
  if (mode === "time-attack") {
    if (!modeState?.course || modeState.course.checkpoints.length !== 5 || modeState.checkpoint !== 0) fail("Time Attack did not start a fixed five-gate course");
    const trafficNearStart = await page.evaluate(() => {
      const player = window.__gameProbe();
      return window.__gameDebug.trafficPos().some((car) => Math.hypot(car.x - player.x, car.z - player.z) < 95);
    });
    if (trafficNearStart) fail("Time Attack spawned NPC traffic near its course start");
    const lapTimer = await page.locator(".hud-timer").textContent();
    const displayedLap = Number((lapTimer ?? "").match(/([\d.]+)с/)?.[1]);
    const elapsedNow = await page.evaluate(() => window.__gameDebug.modeState().elapsed);
    if (!Number.isFinite(displayedLap) || Math.abs(displayedLap - elapsedNow) > 1) fail("Time Attack HUD is not showing elapsed lap time");
    const target = await page.evaluate(() => window.__gameDebug?.orderDest?.());
    if (Math.hypot(target.x - modeState.course.checkpoints[0].x, target.z - modeState.course.checkpoints[0].z) > 0.01) fail("Time Attack did not display its first ordered checkpoint");
    await page.evaluate((point) => window.__gameDebug.teleport(point.x, point.z), modeState.course.checkpoints[1]);
    await page.waitForTimeout(120);
    if ((await page.evaluate(() => window.__gameDebug.modeState().checkpoint)) !== 0) fail("Time Attack accepted an out-of-order checkpoint");
    for (let checkpoint = 0; checkpoint < 4; checkpoint++) {
      await page.evaluate((point) => window.__gameDebug.teleport(point.x, point.z), modeState.course.checkpoints[checkpoint]);
      await page.waitForFunction(index => window.__gameDebug.modeState().checkpoint === index, checkpoint + 1, { timeout: 4000 });
      const nextState = await page.evaluate(() => window.__gameDebug.modeState());
      const nextTarget = await page.evaluate(() => window.__gameDebug.orderDest());
      if (nextState.checkpoint !== checkpoint + 1 || Math.hypot(nextTarget.x - modeState.course.checkpoints[checkpoint + 1].x, nextTarget.z - modeState.course.checkpoints[checkpoint + 1].z) > 0.01) fail(`Time Attack did not advance from gate ${checkpoint + 1} in order`);
      const checkpointToast = await page.locator(".toast").textContent();
      if (!checkpointToast?.includes(`${checkpoint + 2}/5`)) fail("Time Attack checkpoint toast has an inconsistent total");
    }
    await page.evaluate((point) => {
      window.__gameDebug.setElapsedForTest(window.__gameDebug.modeState().course.goldTime - 3);
      window.__gameDebug.teleport(point.x, point.z);
    }, modeState.course.checkpoints[4]);
    await page.locator(".result").waitFor();
  } else {
    await page.evaluate(() => window.__gameDebug.seedDriftChainForTest(0, 40));
    await page.getByText("Зачёт +40", { exact: true }).waitFor();
    await page.evaluate(() => {
      window.__gameDebug.seedDriftChainForTest(260, 240);
      window.__gameDebug.setElapsedForTest(59.95);
    });
    await page.locator(".result").waitFor();
  }
  if (!(await page.getByText(label, { exact: true }).count())) fail(`${label} did not show its result`);
  if (!(await page.locator(".result.ok").count())) fail(`${label} did not finish successfully`);
  const after = await page.evaluate(async () => (await window.__gameDebug.savedProfile() ?? {}));
  const expectedReward = scaleMoney(mode === "drift-trial" ? 450 : 1100);
  if (after.deliveries !== before.deliveries) fail(`${label} incorrectly counted as a delivery`);
  if (after.money < before.money + expectedReward) fail(`${label} did not pay its medal reward`);
  if (after.totalEarn < (before.totalEarn ?? 0) + expectedReward) fail(`${label} reward was not added to career earnings`);
  if (mode === "drift-trial" && !after.unlockedAch.includes("drifter-silver")) fail("Drift Trial silver achievement was not awarded");
  if (mode === "time-attack" && !after.unlockedAch.includes("time-attack-gold")) fail("Time Attack gold achievement was not awarded");
  const freeLapKey = "tokyo:time-attack-course-v1:ae86";
  if (mode === "time-attack" && (after.lapSplits[freeLapKey]?.length !== 5 || after.lapSplits[freeLapKey].at(-1) !== after.records[freeLapKey])) {
    fail("Time Attack did not attach each gate to the matching personal best");
  }
  if (mode === "drift-trial") {
    const offer = page.locator(".finish-puzzle");
    const puzzle = page.locator("dialog.reward-puzzle[open]");
    await page.setViewportSize({ width: 568, height: 320 });
    await offer.click();
    if (!(await puzzle.locator("img").evaluate(img => img.decode().then(() => img.naturalWidth > 0)))) fail("The puzzle illustration did not load");
    const boardFits = await puzzle.locator(".reward-puzzle-board").evaluate(board => {
      const { left, right, top, bottom } = board.getBoundingClientRect();
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
    });
    if (!boardFits) fail("The whole puzzle board did not fit a small handset");
    await puzzle.getByRole("button", {name: "Позже"}).click();
    await offer.click();
    for (const [a,b] of [[1,8],[3,5],[4,9]]) {
      await puzzle.getByRole("button", {name: `Плитка ${a}, место ${b}`, exact:true}).click();
      await puzzle.getByRole("button", {name: `Плитка ${b}, место ${a}`, exact:true}).click();
    }
    await puzzle.getByText('Открыта ливрея «Янтарь порта»!').waitFor();
    await puzzle.getByRole("button", {name:"Готово"}).click();
    await offer.waitFor({state:"hidden"});
    const claimed = await page.evaluate(async () => (await window.__gameDebug.savedProfile()).rewardPuzzle);
    if (claimed.fragments !== 1 || claimed.available) fail("Solving the puzzle did not consume the offer and save its reward");
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await page.screenshot({ path: join(SHOTS, `mode-${mode}-result.png`) });
  const hasRecord = await page.evaluate(async (mode) => Object.keys(((await window.__gameDebug.savedProfile() ?? {}).records ?? {})).some((key) => key.includes(mode === "time-attack" ? ":time-attack-course-v1:" : `:${mode}:`)), mode);
  if (!hasRecord) fail(`${label} personal record was not saved`);
  if (mode === "time-attack") {
    await page.locator('[data-a="replay"]').press("Enter");
  }
  else await page.locator('[data-a="replay"]').click();
  if (await page.evaluate(() => window.__gameDebug?.mode?.()) !== mode) fail(`${label} replay did not restart the same mode`);
  if (!(await raceCountdown.isVisible())) fail(`${label} replay did not start a countdown`);
  await page.keyboard.press("Escape");
  await page.locator('[data-a="retry"]').click();
  if (await page.evaluate(() => window.__gameDebug?.mode?.()) !== mode) fail(`${label} paused retry did not restart the same mode`);
  if (!(await raceCountdown.isVisible())) fail(`${label} paused retry did not start a countdown`);
  if (mode === "time-attack" && (await page.evaluate(() => window.__gameDebug.modeState().checkpoint)) !== 0) fail("Time Attack retry did not reset its checkpoint sequence");
  if (mode === "time-attack") {
    await waitForRaceStart(page);
    if (await page.locator(".hud-lap-split").isVisible()) fail("A lap retry retained the previous checkpoint delta");
    await page.evaluate(({ elapsed, gate }) => {
      window.__gameDebug.setElapsedForTest(elapsed);
      window.__gameDebug.teleport(gate.x, gate.z);
    }, { elapsed: after.lapSplits[freeLapKey][0] + 2, gate: modeState.course.checkpoints[0] });
    await page.locator('.hud-lap-split[data-pace="behind"]').filter({hasText: /К рекорду · \+2,/}).waitFor();
  }
  await page.evaluate(() => window.__gameDebug?.exitMode?.());
}
await page.locator('[data-a="cars"]').click();
for (const [carId, name] of [["silvia", "Nissan Silvia S15"], ["evo", "Mitsubishi Lancer Evo IX"]]) {
  await page.locator(`[data-a="inspect:${carId}"]`).click();
  const car = page.locator(".garage-detail").filter({ hasText: name });
  const button = car.locator(`[data-a="buy:${carId}"]`);
  if (await button.count() !== 1 || await button.isDisabled() !== (carId === "evo")) {
    fail(`${name} did not require ownership of its immediate predecessor`);
  }
}
await page.locator('[data-showroom-stage][data-car="evo"][data-model="ready"]').waitFor();
if (await page.getByText("Перетащи, чтобы повернуть", { exact: false }).count()) fail("The showroom still explains the rotation gesture");
await page.screenshot({ path: join(SHOTS, "mode-unlocked-cars.png") });
await page.locator('[data-a="back"]').click();
const beforeUnlimited = await page.evaluate(async () => (await window.__gameDebug.savedProfile() ?? {}).deliveries);
for (let i = 0; i < 2; i++) {
  await page.locator('[data-a="play"]').click();
  await page.locator('[data-a="activity:delivery"]').click();
  await page.locator('[data-a="map:tokyo"]').click();
  const orderDest = await page.evaluate(() => window.__gameDebug.orderDest());
  if (!orderDest || !(await page.evaluate((point) => window.__gameDebug.roadProbe(point.x, point.z).onRoad, orderDest))) fail("A regular delivery destination is outside the authored road network");
  await waitForRaceStart(page);
  await page.evaluate(() => window.__gameDebug?.finishDelivery?.());
  await page.locator('[data-a="menu"]').click();
}
const afterUnlimited = await page.evaluate(async () => (await window.__gameDebug.savedProfile() ?? {}).deliveries);
if (afterUnlimited !== beforeUnlimited + 2) fail("Ordinary deliveries were not available repeatedly");

// 1) The canvas must actually render content (not a black screen). Judge by reading the drawing
//    buffer, not the screenshot — on headless/swiftshader the compositor may show the canvas as
//    black while the drawing buffer holds the real frame. WebGL needs preserveDrawingBuffer for
//    that read (the verification build enables it); 2D canvases go through getImageData.
const shot = await page.evaluate((id) => {
  const SAMPLES = [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]];
  const el = document.getElementById(id);
  if (!el) {
    const others = Array.from(document.querySelectorAll("canvas")).map((c) => c.id || "(no id)");
    return { kind: "no-canvas", others };
  }
  if (!(el instanceof HTMLCanvasElement)) return { kind: "not-canvas", tag: el.tagName.toLowerCase() };

  const gl = el.getContext("webgl2") || el.getContext("webgl");
  if (gl) {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    if (!w || !h) return { kind: "empty-buffer", api: "webgl", w, h };
    const px = new Uint8Array(4);
    let lit = 0;
    for (const [fx, fy] of SAMPLES) {
      gl.readPixels((w * fx) | 0, (h * fy) | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (px[3] > 0 && px[0] + px[1] + px[2] > 8) lit++;
    }
    return { kind: "lit", api: "webgl", lit, total: SAMPLES.length };
  }

  const ctx = el.getContext("2d");
  if (ctx) {
    const w = el.width, h = el.height;
    if (!w || !h) return { kind: "empty-buffer", api: "2d", w, h };
    let lit = 0;
    try {
      for (const [fx, fy] of SAMPLES) {
        const d = ctx.getImageData((w * fx) | 0, (h * fy) | 0, 1, 1).data;
        if (d[3] > 0 && d[0] + d[1] + d[2] > 8) lit++;
      }
    } catch (e) {
      return { kind: "tainted", message: String(e) };
    }
    return { kind: "lit", api: "2d", lit, total: SAMPLES.length };
  }
  return { kind: "no-context" };
}, CANVAS_ID);

switch (shot.kind) {
  case "no-canvas":
    fail(
      `no element with id="${CANVAS_ID}" on the page, so the render check could not run.\n` +
      `  This script looks up document.getElementById("${CANVAS_ID}"); the template renders that id from src/pages/Home.tsx.\n` +
      (shot.others.length
        ? `  Canvases that do exist: ${shot.others.join(", ")} — you renamed the id.\n`
        : `  There is no <canvas> on the page at all — did startGame() run, or did the page throw before mounting?\n`) +
      `  Fix: keep id="${CANVAS_ID}" in the page, or change CANVAS_ID at the top of this script to the id you use.`
    );
    break;
  case "not-canvas":
    fail(`the element with id="${CANVAS_ID}" is a <${shot.tag}>, not a <canvas> — give the canvas that id (src/pages/Home.tsx), or point CANVAS_ID at the right element.`);
    break;
  case "no-context":
    fail(`#${CANVAS_ID} exposes neither a WebGL nor a 2D context — this is not a drawable canvas, so "black" cannot be judged. Check how the renderer acquires its context in src/game/boot.ts.`);
    break;
  case "tainted":
    fail(`#${CANVAS_ID} is a 2D canvas whose pixels cannot be read back (${shot.message}) — a cross-origin image tainted it. Serve textures from the project itself so the render check can run.`);
    break;
  case "empty-buffer":
    fail(`#${CANVAS_ID} has a zero-sized ${shot.api} buffer (${shot.w}x${shot.h}) — the canvas was never sized. Set renderer.setSize()/canvas.width+height in src/game/boot.ts.`);
    break;
  case "lit":
    if (shot.lit < 2) {
      fail(shot.api === "webgl"
        ? `#${CANVAS_ID} (WebGL) is black: only ${shot.lit}/${shot.total} sampled pixels carry colour. If you are sure the game has visuals, check whether the renderer disabled preserveDrawingBuffer — without it the buffer reads back empty.`
        : `#${CANVAS_ID} (2D) is blank: only ${shot.lit}/${shot.total} sampled pixels carry colour. Nothing was drawn to the 2D context by the time of the check.`);
    }
    break;
  default:
    fail(`unexpected canvas check result: ${JSON.stringify(shot)}`);
}
await page.screenshot({ path: join(SHOTS, "01-title.png") });

// 2) Enter playing
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:delivery"]').click();
await page.locator('[data-a="map:tokyo"]').click();
await waitForRaceStart(page);
const nitroBefore = await page.evaluate(() => window.__gameDebug?.nitroFuel?.());
if (typeof nitroBefore !== "number") fail("Nitro fuel meter is not exposed");
// A slow renderer may not simulate a single frame during a fixed wall-clock
// sleep. Hold both keys until the fuel gauge responds, bounded by game time.
const boostStart = await page.evaluate(() => window.__gameDebug.modeState().elapsed);
await page.keyboard.down("KeyW");
await page.keyboard.down("ShiftLeft");
try {
  await page.waitForFunction(({ fuel, start }) => {
    const debug = window.__gameDebug;
    return debug.nitroFuel() < fuel || debug.modeState().elapsed - start >= 0.7;
  }, { fuel: nitroBefore, start: boostStart }, { timeout: 12000 });
} finally {
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyW");
}
const nitroAfter = await page.evaluate(() => window.__gameDebug.nitroFuel());
if (!(nitroAfter < nitroBefore && nitroAfter >= 0)) fail("Shift did not consume bounded nitro fuel");

// 3) Check direction without assuming a fixed frame rate on software-rendered CI.
async function checkDirection(key, axis, direction, distance = 0.05) {
  const before = await page.evaluate(() => ({ position: window.__gameProbe(), elapsed: window.__gameDebug.modeState().elapsed }));
  let passed = false;
  await page.keyboard.down(key);
  try {
    const result = await page.waitForFunction(
      ({ before, axis, direction, distance }) => {
        const moved = (window.__gameProbe()[axis] - before.position[axis]) * direction > distance;
        const elapsed = window.__gameDebug.modeState().elapsed - before.elapsed;
        return moved || elapsed >= 1.5 ? { passed: moved && elapsed <= 1.5 } : false;
      },
      { before, axis, direction, distance },
      { timeout: 12000 },
    );
    passed = (await result.jsonValue()).passed;
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
  } finally {
    await page.keyboard.up(key);
  }
  if (!passed) {
    const state = await page.evaluate(() => ({
      position: window.__gameProbe(), elapsed: window.__gameDebug.modeState().elapsed,
      speed: window.__gameDebug.speed(), screen: window.__gameDebug.screen(),
    }));
    console.error(`${key} did not travel ${distance} on ${axis}: ${JSON.stringify({ before, after: state })}`);
  }
  return passed;
}

const probe = await page.evaluate(() => !!window.__gameProbe);
if (probe) {
  // Test reverse from a stop independently of the nitro run above.
  await page.evaluate(() => window.__gameDebug.teleport(0, 0, Math.PI));
  if (!await checkDirection("KeyS", "z", 1, 0.75)) fail("S did not move the car backwards at a useful speed");
  await page.evaluate(() => window.__gameDebug.teleport(0, 0, Math.PI));
  if (!await checkDirection("KeyW", "z", -1)) fail("W did not move forward");
  // Steering changes heading while gas keeps the car moving.
  await page.keyboard.down("KeyW");
  const steeredRight = await checkDirection("KeyD", "x", 1);
  await page.keyboard.up("KeyW");
  if (!steeredRight) fail("D did not move right");
} else {
  console.warn("WARN: window.__gameProbe not injected, skipping direction assertions (expose a player-coordinate probe in src/game/boot.ts)");
}

// 4) Gameplay screenshot + pause and resume an active race
await page.screenshot({ path: join(SHOTS, "02-gameplay.png") });
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
await page.screenshot({ path: join(SHOTS, "03-paused.png") });
const elapsedAtPause = await page.evaluate(() => window.__gameDebug.modeState().elapsed);
await page.locator('[data-a="resume"]').click();
if (await raceCountdown.isVisible()) fail("Resuming an active race started a countdown");
await page.waitForFunction((elapsed) => window.__gameDebug.modeState().elapsed > elapsed, elapsedAtPause);

console.log("Gameplay smoke passed; checking audit regressions across maps and tabs.");
// Audit regressions across maps, mobile input, and shared saves.
await page.evaluate(() => {
  window.__gameDebug.exitMode();
  window.__gameDebug.setLegacyMapsForTest([]);
});
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:drift-trial"]').click();
if (await page.locator('[data-a="map:yokohama"]').count()) fail("Free-play medals bypassed the career gate");
await page.evaluate(() => {
  window.__gameDebug.exitMode();
  window.__gameDebug.setLegacyMapsForTest(["yokohama","spb","kazan","sochi"]);
});
const cityLandmarks = {
  tokyo: ["shrine-gate", "tokyo-radio-tower"],
  yokohama: ["marine-observation-tower"],
  spb: ["admiralty-spire", "palace-embankment", "central-neva-bridge"],
  kazan: ["soyembika-tower", "kul-sharif-mosque", "kazan-family-centre"],
  sochi: ["fisht-stadium", "marine-terminal", "seaside-palms"],
};
const cityPalettes = new Set();
for (const [city, landmarks] of Object.entries(cityLandmarks)) {
  await page.locator('[data-a="play"]').click();
  await page.locator('[data-a="activity:delivery"]').click();
  await page.locator(`[data-a="map:${city}"]`).click();
  const state = await page.evaluate(() => {
    const debug = window.__gameDebug;
    const mapId = debug.mapId();
    const world = debug.scene.getObjectByName(`world-${mapId}`);
    const batches = world.getObjectByName("city-buildings").children.filter((mesh) => mesh.isInstancedMesh);
    const atlas = batches[0]?.material.map;
    const ground = world.getObjectByName("city-ground");
    const decks = [];
    world.traverse((object) => { if (object.name === "road-deck") decks.push(object); });
    let clearCrossing = true;
    if (mapId === "sochi") {
      const texture = ground.material.map.image;
      const size = ground.geometry.parameters.width;
      const pixels = texture.getContext("2d");
      const toPixel = (value) => Math.floor((value / size + 0.5) * texture.width);
      clearCrossing = [[5.85, 2], [-5.85, -2], [2, 5.35], [-2, -5.35]].every(([x, z]) => {
        const [r, g, b] = pixels.getImageData(toPixel(x), toPixel(z), 1, 1).data;
        return Math.max(r, g, b) < 130;
      });
    }
    return {
      city: mapId, cache: debug.worldCacheSize(), buildings: debug.cityBuildingCount(), traffic: debug.trafficPos().length,
      landmarks: world.getObjectByName(`landmarks-${mapId}`).children.map((mesh) => mesh.name),
      batches: batches.length, instanceCount: batches.reduce((count, mesh) => count + mesh.count, 0),
      sharedAtlas: !!atlas && atlas.image.width === 512 && batches.every((mesh) => mesh.material.map === atlas),
      fog: debug.scene.fog.color.getHex(),
      decks: decks.length, sharedDeckSurface: decks.every((deck) => deck.material === ground.material), clearCrossing,
    };
  });
  if (state.city !== city || state.cache > 2 || state.buildings < (city === "yokohama" ? 350 : 400) || state.traffic < 5) {
    fail(`Unexpected world after switching to ${city}: ${JSON.stringify(state)}`);
  }
  if (state.batches !== 2 || state.instanceCount !== state.buildings || !state.sharedAtlas ||
      !landmarks.every((name) => state.landmarks.includes(name))) {
    fail(`Missing landmark or architecture batch in ${city}: ${JSON.stringify(state)}`);
  }
  if (state.decks !== (city === "yokohama" || city === "spb" ? 3 : 0) || !state.sharedDeckSurface || !state.clearCrossing) {
    fail(`Broken roadway paint or deck transition in ${city}: ${JSON.stringify(state)}`);
  }
  cityPalettes.add(state.fog);
  await page.evaluate(() => window.__gameDebug.exitMode());
}
if (cityPalettes.size !== Object.keys(cityLandmarks).length) fail("Cities reuse the same scene lighting palette");

await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:delivery"]').click();
await page.locator('[data-a="map:tokyo"]').click();
const deliveriesBefore = await page.evaluate(() => window.__gameDebug.profile().deliveries);
await waitForRaceStart(page);
await page.evaluate(() => {
  const debug = window.__gameDebug;
  const dest = debug.orderDest();
  debug.setCargoForTest(0);
  debug.teleport(dest.x, dest.z);
});
await page.locator(".result.bad").waitFor();
if (await page.evaluate(() => window.__gameDebug.profile().deliveries) !== deliveriesBefore) fail("Destroyed cargo counted as delivered");

await page.locator('[data-a="menu"]').click();
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="activity:time-attack"]').click();
await page.locator('[data-a="map:tokyo"]').click();
await waitForRaceStart(page);
await page.evaluate(() => window.__gameDebug.setElapsedForTest(9999));
await page.locator(".result.bad").waitFor();
if (!(await page.getByText("Время до схода", { exact: false }).isVisible())) fail("Failed Time Attack was presented as a finished lap");
// Enter a career event through its brief and continue from the saved result.
await page.locator('[data-a="menu"]').click();
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="career"]').click();
let careerHtml = await page.locator(".career-board").innerHTML();
if (/Ёкохама|Петербург|Казань|Сочи|Неоновая дуга|Внешнее кольцо/i.test(careerHtml)) fail("Career revealed a locked chapter or event identity");
const nextCareerStage = page.locator(".career-stages button:enabled").and(page.getByRole("button", { name: "Закрытый этап", exact: true }));
const nextCareerChapter = page.locator(".career-mast nav button:enabled").and(page.getByRole("button", { name: "Закрытая глава", exact: true }));
if (await nextCareerStage.count() !== 1 || await nextCareerChapter.count() !== 1) fail("More than one locked entry can be inspected in a career sequence");
await nextCareerStage.press("Enter");
if (!(await page.getByText("Пройди этап 1", { exact: true }).isVisible()) || await page.locator(".career-launch").count()) {
  fail("The locked event did not show only its unlock requirement");
}
await nextCareerChapter.press("Space");
if (!(await page.getByText("Пройди этап 3", { exact: true }).isVisible()) || await page.locator(".career-launch").count()) {
  fail("The locked chapter did not show only its unlock requirement");
}
careerHtml = await page.locator(".career-atlas").innerHTML();
if (/--district-image|Ёкохама|Смена в порту|Drift Trial|Time Attack|port-route/.test(careerHtml)) fail("The locked chapter revealed its city or events");
await page.locator('[data-a="chapter-0"]').click();
if (!(await page.locator(".career-route-hint").isVisible())) fail("The first career delivery is missing its route briefing");
await page.locator('[data-a="launch"]').click();
const firstOrderStart = await page.evaluate(() => ({ position: window.__gameProbe(), dest: window.__gameDebug.orderDest() }));
if (firstOrderStart.position.x !== 0 || firstOrderStart.position.z !== -64 || firstOrderStart.dest.x !== 58 || firstOrderStart.dest.z !== -116) {
  fail("The first career delivery did not launch on its authored route");
}
await waitForRaceStart(page);
await page.evaluate(() => window.__gameDebug.setCargoForTest(95.7376));
await page.waitForFunction(() => document.querySelector(".hud-cargo-text")?.textContent === "груз 95%");
await page.evaluate(() => window.__gameDebug.teleport(58, -116));
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
await page.locator(".finish-gauge").filter({hasText:"Груз"}).getByText("95%", {exact:true}).waitFor();
await page.locator(".result-lines").getByText("Следующая звезда · Сохранить 96% груза", {exact:true}).waitFor();
if (await page.evaluate(async () => (await window.__gameDebug.savedProfile()).career["tokyo-delivery"]) !== 2) {
  fail("Cargo display and career stars disagreed at the third-star threshold");
}
await page.locator('[data-a="career-next"]').click();
if (await page.locator('[data-a="stage-2"]').getAttribute("aria-pressed") !== "true") fail("Career did not select the next event");
if (!(await page.getByRole("heading", { name: "Неоновая дуга" }).isVisible())) fail("The newly opened event did not reveal its title after returning from the race");
await nextCareerStage.click();
if (!(await page.getByText("Пройди этап 2", { exact: true }).isVisible())) fail("The next locked event did not advance after the first race");
await page.locator('[data-a="stage-2"]').click();
await page.locator('[data-a="launch"]').click();
const driftStart = await page.evaluate(() => ({ position: window.__gameProbe(), visible: window.__gameDebug.scene.getObjectByName("career-drift-markings")?.visible }));
if (driftStart.position.x !== 44 || driftStart.position.z !== -16 || !driftStart.visible) fail("Neon Arc did not start at the marked drift approach");
const driftTutorial = page.locator('dialog.tutorial[open] [data-a="tut-ok"]');
if (await driftTutorial.isVisible()) await driftTutorial.click();
await waitForRaceStart(page);
const arcOnMinimap = await page.locator("#minimap").evaluate((map) => {
  const pixels = map.getContext("2d").getImageData(0, 0, map.width, map.height).data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] === 255 && pixels[i + 1] === 146 && pixels[i + 2] === 214) return true;
  }
  return false;
});
if (!arcOnMinimap) fail("Neon Arc was missing from the minimap");
await page.screenshot({path: join(SHOTS, "career-neon-arc.png")});
await page.keyboard.down("KeyW");
try {
  await page.waitForFunction(() => window.__gameDebug.speed() >= 11);
  await page.keyboard.down("KeyD");
  await page.keyboard.down("Space");
  await page.waitForFunction(() => window.__gameDebug.modeState().careerDriftSeconds >= 0.6);
} finally {
  await page.keyboard.up("Space");
  await page.keyboard.up("KeyD");
  await page.keyboard.up("KeyW");
}
await page.evaluate(() => window.__gameDebug.setElapsedForTest(59.98));
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
await page.locator('[data-a="career-next"]').click();
await page.locator('[data-a="launch"]').click();
const careerFinal = await page.evaluate(() => ({ course: window.__gameDebug.modeState().course, guide: window.__gameDebug.scene.getObjectByName("career-drift-markings")?.visible }));
if (careerFinal.guide || careerFinal.course.recordKey !== "career-outer-ring-v1" || careerFinal.course.checkpointNames.length !== 5) {
  fail("Tokyo's final did not switch to its authored gates or leaked the drift guide");
}
const finalTutorial = page.locator('dialog.tutorial[open] [data-a="tut-ok"]');
if (await finalTutorial.isVisible()) await finalTutorial.click();
await waitForRaceStart(page);
await page.locator(".hud-order").filter({hasText: "Восточный поворот"}).waitFor();
const freeLapRecord = await page.evaluate(async () => (await window.__gameDebug.savedProfile()).records["tokyo:time-attack-course-v1:ae86"]);
for (const [index, gate] of careerFinal.course.checkpoints.entries()) {
  await page.evaluate(({x,z}) => window.__gameDebug.teleport(x,z), gate);
  await page.waitForFunction(expected => window.__gameDebug.modeState().checkpoint === expected, index + 1);
}
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
const careerSave = await page.evaluate(async () => (await window.__gameDebug.savedProfile()));
if (!careerSave.career["tokyo-time-attack"] || !careerSave.records["tokyo:career-outer-ring-v1:ae86"] ||
  careerSave.records["tokyo:time-attack-course-v1:ae86"] !== freeLapRecord) fail("Career final did not preserve independent lap records");
const profileBeforePractice = await page.evaluate(async () => JSON.stringify(await window.__gameDebug.savedProfile()));
await page.locator('[data-a="menu"]').click();
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="drift-practice"]').click();
const practiceStart = await page.evaluate(() => ({...window.__gameProbe(), ...window.__gameDebug.practice()}));
if (practiceStart.x !== 44 || practiceStart.z !== -16 || practiceStart.phase !== "approach" || practiceStart.car !== "ae86") fail("The practice attempt did not use the fixed stock AE86 start");
if (await page.locator(".hud-nitro").isVisible()) fail("Practice still shows a disabled nitro instrument");
await page.locator('dialog.tutorial[open] [data-a="tut-ok"]').click();
await waitForRaceStart(page);
await page.keyboard.down("KeyW");
try {
  await page.waitForFunction(() => window.__gameDebug.practice()?.phase === "hold");
} finally {
  await page.keyboard.up("KeyW");
}
await page.locator(".hud-combo-status").filter({hasText: /Удержание/}).waitFor();
await page.evaluate(() => window.__gameDebug.setElapsedForTest(19.98));
await page.getByText("ЕЩЁ ПОПЫТКА", {exact:true}).waitFor();
if ((await page.locator(".practice-stages li").evaluateAll(items => items.map(item => item.dataset.state))).join(",") !== "done,retry,waiting") {
  fail("The practice result did not highlight the phase that needs another attempt");
}
await page.locator(".result-lines").getByText("Время вышло в дуге", { exact: false }).waitFor();
await page.getByRole("button", {name:"Повторить тренировку"}).click();
const practiceRetry = await page.evaluate(() => ({...window.__gameProbe(), ...window.__gameDebug.practice()}));
if (JSON.stringify(practiceStart) !== JSON.stringify(practiceRetry)) fail("A practice retry did not reset the same position and phase");
await page.keyboard.press("Escape");
await page.locator('[data-a="quit"]').click();
if (await page.evaluate(async () => JSON.stringify(await window.__gameDebug.savedProfile())) !== profileBeforePractice) fail("Practice modified the saved profile");

await page.setViewportSize({ width: 960, height: 540 });
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="career"]').click();
await page.locator('[data-a="chapter-1"]').click();
const widePort = page.locator('[data-a="port-route:avenue"]');
const shortPort = page.locator('[data-a="port-route:terminal"]');
if ((await widePort.getAttribute("aria-pressed")) !== "true" || !(await shortPort.isVisible())) fail("Yokohama is missing its two route choices");
await page.locator('[data-a="launch"]').click();
const portStart = await page.evaluate(() => window.__gameProbe());
const wideTarget = await page.evaluate(() => window.__gameDebug.orderDest());
if (wideTarget.x !== 0 || wideTarget.z !== 17) fail("The wide port route did not start at its avenue gate");
await waitForRaceStart(page);
for (const [index, stop] of [{ x: 0, z: 17 }, { x: 80, z: 44 }, { x: 103, z: 85 }].entries()) {
  await page.evaluate(({ x, z }) => window.__gameDebug.teleport(x, z), stop);
  if (index < 2) await page.waitForFunction(({ x, z }) => {
    const next = window.__gameDebug.orderDest();
    return next && (next.x !== x || next.z !== z);
  }, stop);
}
await page.getByText("ЭТАП ПРОЙДЕН", { exact: true }).waitFor();
await page.locator('[data-a="menu"]').click();
await page.locator('[data-a="play"]').click();
await page.locator('[data-a="career"]').click();
await page.locator('[data-a="chapter-1"]').click();
await page.locator('[data-a="stage-4"]').click();
await shortPort.focus();
await shortPort.press("Enter");
if ((await shortPort.getAttribute("aria-pressed")) !== "true") fail("The shortcut could not be selected");
if (!(await shortPort.evaluate(button => document.activeElement === button))) fail("Choosing the shortcut lost keyboard focus");
await page.locator('[data-a="launch"]').click();
const shortcutStart = await page.evaluate(() => window.__gameProbe());
if (JSON.stringify(portStart) !== JSON.stringify(shortcutStart) || Math.abs(shortcutStart.x - 156) > 0.01) fail("Port route choices did not share the same start");
await waitForRaceStart(page);
await page.evaluate(() => window.__gameDebug.teleport(103, 85));
await page.waitForFunction(() => window.__gameDebug.modeState().elapsed > 0.2);
const stopAfterSkip = await page.evaluate(() => window.__gameDebug.orderDest());
if (stopAfterSkip.x !== 130 || stopAfterSkip.z !== -5) fail("Skipping the terminal finished the shortcut");
await page.waitForFunction(() => {
  const { scene, roadProbe, resolveBoundary } = window.__gameDebug;
  const entry = scene.getObjectByName("gantry-crane-east-terminal-entry");
  const row = scene.getObjectByName("container-row-terminal-row-apex");
  const apron = scene.getObjectByName("east-loading-apron-markings");
  const contact = resolveBoundary(105.3, 21);
  return entry?.getObjectByName("east-terminal-wayfinding") && row?.getObjectByName("kenney-terminal-container") &&
    apron && roadProbe(111, 90).onRoad && (contact.x !== 105.3 || contact.z !== 21);
});
const portStops = [{ x:130, z:-5 }, {x:91, z:52.5}, {x:103, z:85}];
for (const [index, stop] of portStops.entries()) {
  await page.evaluate(({x,z}) => window.__gameDebug.teleport(x,z), stop);
  if (index < portStops.length - 1) {
    await page.waitForFunction(({x,z}) => {
      const target = window.__gameDebug.orderDest();
      return target?.x === x && target.z === z;
    }, portStops[index + 1]);
  }
}
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
await page.locator('[data-a="career-next"]').click();
await page.locator('[data-a="launch"]').click();
const portDrift = await page.evaluate(() => ({ position: window.__gameProbe(), map: window.__gameDebug.mapId(), visible: window.__gameDebug.scene.getObjectByName("career-drift-markings")?.visible }));
if (portDrift.map !== "yokohama" || portDrift.position.x !== 0 || portDrift.position.z !== -16 || !portDrift.visible) fail("Container Slalom did not start on the marked port roundabout");
await waitForRaceStart(page);
await page.evaluate(() => { window.__gameDebug.seedDriftChainForTest(160, 0); window.__gameDebug.setElapsedForTest(59.98); });
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
await page.locator('[data-a="career-next"]').click();
await page.locator('[data-a="launch"]').click();
const portFinal = await page.evaluate(() => window.__gameDebug.modeState().course);
if (portFinal.recordKey !== "career-freight-loop-v1" || portFinal.checkpointNames.length !== 5) fail("Freight Loop did not load its own ordered gates");
await page.locator(".hud-order").filter({hasText:"Южные склады"}).waitFor();
await waitForRaceStart(page);
for (const [index, gate] of portFinal.checkpoints.entries()) {
  await page.evaluate(({x,z}) => window.__gameDebug.teleport(x,z), gate);
  await page.waitForFunction(expected => window.__gameDebug.modeState().checkpoint === expected, index + 1);
}
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
await page.locator('[data-a="career-next"]').click();
await page.locator('[data-a="chapter-2"]').click();
await page.locator('[data-a="launch"]').click();
const bridgeStart = await page.evaluate(() => ({
  position: window.__gameProbe(), target: window.__gameDebug.orderDest(),
  visible: window.__gameDebug.scene.getObjectByName("career-west-bridge-markings")?.visible,
}));
if (bridgeStart.position.x !== -64 || bridgeStart.position.z !== 58 ||
    bridgeStart.target.x !== -116 || bridgeStart.target.z !== 121 || !bridgeStart.visible) {
  fail("Petersburg did not start on the marked west bridge route");
}
await waitForRaceStart(page);
await page.evaluate(() => {
  const debug = window.__gameDebug;
  debug.damageTest();
  debug.damageTest();
  debug.teleport(-80, 120);
});
await page.waitForFunction(() => window.__gameDebug.carVisualHeight() < -0.5);
await page.locator(".result.bad").getByText("Машина затонула.").waitFor();
const drownedSave = await page.evaluate(async () => (await window.__gameDebug.savedProfile()));
if (drownedSave.career["spb-delivery"]) fail("A run that ended in open water awarded career stars");
await page.locator('[data-a="career-next"]').click();
await waitForRaceStart(page);
if (!(await page.evaluate(() => {
  const debug = window.__gameDebug;
  return debug.carVisualHeight() === 0 && debug.hp() > 0 && !debug.wrecked();
}))) fail("Retry did not recover the submerged wreck");
await page.evaluate(() => window.__gameDebug.teleport(-116, 121));
await page.waitForFunction(() => {
  const target = window.__gameDebug.orderDest();
  return target?.x === 44 && target.z === 145;
});
const prematureBridgePay = await page.evaluate(() => {
  const debug = window.__gameDebug;
  const before = debug.profile().money;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (let step = 0; step < 30; step++) {
      debug.driveCareerSectorStepForTest(-116, 135 + step / 3, -116, 135 + (step + 1) / 3, 12, 7, true);
    }
    for (let step = 0; step < 30; step++) {
      debug.driveCareerSectorStepForTest(-116 + step / 2, 145, -116 + (step + 1) / 2, 145, 12, 7, true);
    }
  }
  return debug.profile().money !== before;
});
if (prematureBridgePay) fail("The west bridge paid its bonus before the delivery finished");
await page.locator(".hud-drift").filter({hasText:`Чистый сектор · +₽${formatCompactNumber(scaleMoney(160))} к доставке`}).waitFor();
await page.evaluate(() => window.__gameDebug.teleport(44, 145));
await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
await page.locator(".finish-reward").filter({hasText:"Чистый съезд с моста"}).getByText(`₽${formatCompactNumber(scaleMoney(160))}`, {exact:true}).waitFor();
await page.locator(".result-lines").getByText("Получен комплект AE86 · Ледорез", {exact:true}).waitFor();
if (!(await page.evaluate(async () => (await window.__gameDebug.savedProfile()).neva.bridgeRim))) {
  fail("A clean West Bridge delivery did not save its AE86 rim reward");
}

const laterChapters = [
  { map: "spb", driftStart: [38, -16], final: "career-embankment-loop-v1" },
  { map: "kazan", driftStart: [37, -16], final: "career-kremlin-ring-v1", stops: [[-50, 62.125], [73, 57]] },
  { map: "sochi", driftStart: [8.64, 129.48], final: "career-black-sea-loop-v1", stops: [[16, -151], [-90, -121.931]] },
];
for (const chapter of laterChapters) {
  if (chapter.stops) {
    await page.locator('[data-a="career-next"]').click();
    if (chapter.map === "kazan") {
      const market = page.locator('[data-a="kazan-route:old-town"]');
      const depot = page.locator('[data-a="kazan-route:depot"]');
      if (await market.getAttribute("aria-pressed") !== "true") fail("Kazan changed the default route for existing saves");
      await depot.press("Enter");
      if (await depot.getAttribute("aria-pressed") !== "true") fail("Kazan's route choice could not be selected by keyboard");
      await page.locator('[data-a="launch"]').click();
      await waitForRaceStart(page);
      await page.locator(".hud-drift").filter({hasText:`Премия ₽${formatCompactNumber(scaleMoney(190))}`}).waitFor();
      await page.evaluate(() => window.__gameDebug.teleport(73,57));
      await page.waitForFunction(() => window.__gameDebug.modeState().elapsed > 0.3);
      const depotGate = await page.evaluate(() => window.__gameDebug.orderDest());
      if (depotGate?.x !== 62 || depotGate.z !== 44.5) fail("Kazan accepted a delivery that skipped the depot");
      await page.evaluate(() => window.__gameDebug.teleport(62,44.5));
      await page.locator(".hud-order").filter({hasText:"2/2 · Финиш в слободе"}).waitFor();
      await page.evaluate(() => window.__gameDebug.teleport(73,57));
      await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
      await page.locator(".finish-reward").filter({hasText:"Премия за срочный заказ"}).getByText(`₽${formatCompactNumber(scaleMoney(190))}`, {exact:true}).waitFor();
      await page.locator('[data-a="career-next"]').click();
      await page.locator('[data-a="stage-10"]').click();
      await market.click();
    }
    await page.locator('[data-a="launch"]').click();
    await waitForRaceStart(page);
    for (const [x, z] of chapter.stops) {
      await page.waitForFunction(([x,z]) => {
        const target = window.__gameDebug.orderDest();
        return target?.x === x && target.z === z;
      }, [x,z]);
      await page.evaluate(([x,z]) => window.__gameDebug.teleport(x,z), [x,z]);
    }
    await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
  }
  await page.locator('[data-a="career-next"]').click();
  await page.locator('[data-a="launch"]').click();
  const drift = await page.evaluate(() => ({
    position: window.__gameProbe(), map: window.__gameDebug.mapId(),
    visible: window.__gameDebug.scene.getObjectByName("career-drift-markings")?.visible,
  }));
  if (drift.map !== chapter.map || !drift.visible || Math.hypot(drift.position.x - chapter.driftStart[0], drift.position.z - chapter.driftStart[1]) > 0.01) {
    fail(`The marked drift stage in ${chapter.map} did not start on its own route`);
  }
  if (chapter.map === "sochi") {
    await page.locator('.hud-drift[data-chain="approach"]').filter({ hasText: "Дуга 1/2" }).waitFor();
    const markerNames = await page.evaluate(() => window.__gameDebug.scene.getObjectByName("career-drift-markings").children.map(({name}) => name));
    if (markerNames.filter(name => /sochi-drift-[12]-(entry|apex|exit)$/.test(name)).length !== 6) fail("Sochi drift chain is missing its six markers");
  }
  await waitForRaceStart(page);
  await page.evaluate(() => {
    window.__gameDebug.seedDriftChainForTest(200, 0);
    window.__gameDebug.setElapsedForTest(59.98);
  });
  await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
  if (chapter.map === "sochi") {
    await page.locator(".result-lines").getByText("Связка 0/2 · заезд без попытки").waitFor();
  }

  await page.locator('[data-a="career-next"]').click();
  await page.locator('[data-a="launch"]').click();
  const final = await page.evaluate(() => window.__gameDebug.modeState().course);
  if (final.recordKey !== chapter.final || final.checkpointNames?.length !== 5) fail(`Career gates were not loaded in ${chapter.map}`);
  await waitForRaceStart(page);
  for (const [index, gate] of final.checkpoints.entries()) {
    await page.evaluate(({x,z}) => window.__gameDebug.teleport(x,z), gate);
    await page.waitForFunction(expected => window.__gameDebug.modeState().checkpoint === expected, index + 1);
  }
  await page.getByText("ЭТАП ПРОЙДЕН", {exact:true}).waitFor();
}
const completedCareer = await page.evaluate(async () => (await window.__gameDebug.savedProfile()));
if (Object.keys(completedCareer.career).length !== 15 || !completedCareer.records["sochi:career-black-sea-loop-v1:ae86"]) {
  fail("The coast final did not persist completion of all career stages");
}
await page.close();

const mobileContext = await browser.newContext({ ...renderOptions, hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
const mobile = await mobileContext.newPage();
mobile.setDefaultTimeout(90000);
mobile.on("pageerror", (e) => consoleErrors.push(String(e)));
await mobile.clock.setFixedTime(new Date("2026-11-22T23:59:54Z"));
await mobile.addInitScript(() => {
  const raw = JSON.stringify({ money: 21000, deliveries: 7, carId: "ae86", ownedCars: ["ae86"], mapId: "old-map", upgrades: {}, unlockedAch: null });
  localStorage.setItem("delivery-drift-86-save-v1", raw);
  localStorage.setItem("delivery-drift-86-records-v1", JSON.stringify({
    "tokyo:time-attack-course-v1:ae86": "invalid",
    "tokyo:drift-trial:ae86": 260,
  }));
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    const writing = put.apply(this, args);
    if (this.name === "profiles" && window.denyProfileWrite) {
      writing.addEventListener("success", () => this.transaction.abort(), { once: true });
    }
    return writing;
  };
});
await mobile.goto(`http://127.0.0.1:${port}/`);
await mobile.locator('[data-a="event-start"]').tap();
const touchTutorial = mobile.locator("dialog.tutorial[open]");
if (!(await touchTutorial.getByText(/джойстике/).isVisible())) fail("Touch tutorial did not show the joystick");
const tickBefore = await mobile.evaluate(() => window.__gameDebug.ticks());
await mobile.waitForFunction((start) => window.__gameDebug.ticks() > start + 8, tickBefore);
if (await mobile.evaluate(() => window.__gameDebug.modeState().elapsed) !== 0) fail("Mobile tutorial consumed race time");
await touchTutorial.locator('[data-a="tut-ok"]').tap();
await waitForRaceStart(mobile);
if (!(await mobile.locator("#touch-controls").isVisible())) fail("Touch controls were not enabled after the countdown");
for (const [width, height] of [[568, 320], [844, 390]]) {
  await mobile.setViewportSize({width,height});
  const overlaps = await mobile.locator(".hud-right").evaluate((instrument) => {
    const a = instrument.getBoundingClientRect();
    const overlapsInstrument = (control) => {
      const b = control.getBoundingClientRect();
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    };
    return a.left < 0 || a.right > innerWidth || a.bottom > innerHeight ||
      [...document.querySelectorAll("#touch-controls > *, .hud-pause")].some(overlapsInstrument);
  });
  if (overlaps) fail(`At ${width}px the driving instruments overlap a touch control or leave the viewport`);
  const radioTextFits = await mobile.locator(".hud-drift").evaluate((readout) => {
    const hud = readout.closest(".hud");
    const mode = hud.dataset.mode;
    const text = readout.textContent;
    hud.dataset.mode = "radio-silence";
    readout.textContent = "Побеги 1/3 · Пакеты 0/3 · занос +₽30";
    const fits = readout.scrollWidth <= readout.clientWidth + 1;
    readout.textContent = text;
    hud.dataset.mode = mode;
    return fits;
  });
  if (!radioTextFits) fail(`At ${width}px the Radio Silence readout overflows the touch HUD`);
}
const handbrake = mobile.locator("#tc-hb");
const touch = await mobileContext.newCDPSession(mobile);
const joystickBox = await mobile.locator("#tc-wheel").boundingBox();
const joystickStart = { x: joystickBox.x + joystickBox.width / 2, y: joystickBox.y + 48 };
await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [joystickStart] });
await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...joystickStart, y: joystickStart.y - 54 }] });
await mobile.waitForFunction(() => window.__gameDebug.speed() >= 12);
await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
const brakeButton = mobile.locator("#tc-brake");
const brakeBox = await brakeButton.boundingBox();
await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: brakeBox.x + brakeBox.width / 2,y: brakeBox.y + brakeBox.height / 2 }] });
await mobile.waitForFunction(() => Math.abs(window.__gameDebug.speed()) < 1e-8);
const stoppedAt = await mobile.evaluate(() => ({ ...window.__gameProbe(), ticks: window.__gameDebug.ticks() }));
await mobile.waitForFunction(tick => window.__gameDebug.ticks() >= tick + 10, stoppedAt.ticks);
const afterBrake = await mobile.evaluate(() => window.__gameProbe());
if (Math.hypot(afterBrake.x - stoppedAt.x, afterBrake.z - stoppedAt.z) > 1e-7) fail("The held mobile brake let the car creep after stopping");
await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
if (await brakeButton.evaluate(button => button.classList.contains("on"))) fail("Cancelled mobile brake stayed pressed");
const handbrakeBox = await handbrake.boundingBox();
const touchPoint = { x: handbrakeBox.x + handbrakeBox.width / 2, y: handbrakeBox.y + handbrakeBox.height / 2 };
await handbrake.evaluate((button) => {
  button.addEventListener("pointerdown", (event) => {
    button.dataset.testPointerId = String(event.pointerId);
  }, { once: true });
});
const handbrakeCaptured = () => handbrake.evaluate((button) => button.hasPointerCapture(Number(button.dataset.testPointerId)));
await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint] });
if (!(await handbrakeCaptured())) fail("A held touch did not capture the handbrake pointer");
await mobile.setViewportSize({width:390,height:844});
await mobile.locator("#turn-phone:modal").waitFor();
if (await handbrakeCaptured()) fail("Rotation cleared the handbrake UI but left the old pointer captured");
await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
const frozenTime = await mobile.evaluate(() => window.__gameDebug.modeState().elapsed);
await mobile.waitForTimeout(350);
if (await mobile.evaluate(() => window.__gameDebug.modeState().elapsed) !== frozenTime) fail("Portrait consumed race time");
await mobile.setViewportSize({width:844,height:390});
await mobile.locator("#turn-phone").waitFor({state:"hidden"});
// Returning to landscape leaves the player in control of resuming the race.
const rotated = await mobile.evaluate(() => ({
  screen: window.__gameDebug.screen(), elapsed: window.__gameDebug.modeState().elapsed,
}));
if (rotated.screen !== "paused" || rotated.elapsed !== frozenTime) fail("Rotation did not preserve the paused race");
await mobile.locator('[data-a="resume"]').tap();
await mobile.waitForFunction(t => window.__gameDebug.modeState().elapsed > t, frozenTime);
await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint] });
if (!(await handbrake.evaluate((button) => button.classList.contains("on")))) fail("The handbrake did not accept a new touch after rotation");
await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await touch.detach();
const beforeWeeklySave = await mobile.evaluate(() => window.__gameDebug.savedProfile());
await mobile.clock.setFixedTime(new Date("2026-11-23T00:00:02Z"));
await mobile.evaluate(() => {
  window.denyProfileWrite = true;
  window.__gameDebug.finishWeekly();
});
await mobile.locator(".result.ok").waitFor();
if (!(await mobile.getByText("Маршруты недели от 2026-11-16: 1/3", { exact: true }).isVisible())) fail("Weekly finish was credited to the wrong week");
const notice = mobile.locator(".save-notice");
await notice.waitFor({ state: "visible" });
const afterAbort = await mobile.evaluate(() => window.__gameDebug.savedProfile());
if (JSON.stringify(afterAbort) !== JSON.stringify(beforeWeeklySave)) fail("An aborted weekly transaction changed the saved profile");
await mobile.evaluate(() => { window.denyProfileWrite = false; });
await notice.getByRole("button").tap();
await notice.waitFor({ state: "hidden" });
const saved = await mobile.evaluate(async () => (await window.__gameDebug.savedProfile()));
if (saved.money <= scaleMoney(21000) || saved.deliveries !== 8 || saved.weeklyCompletions["2026-11-16"]?.length !== 1 ||
    saved.weeklyCompletions["2026-11-23"]?.length || saved.mapId !== "tokyo") fail("Retry failed to retain the career and old weekly result");

await mobile.locator('[data-a="menu"]').tap();
const weeklyDismiss = mobile.locator('[data-a="event-dismiss"]');
if (await weeklyDismiss.isVisible()) await weeklyDismiss.tap();
await mobile.locator('[data-a="play"]').tap();
await mobile.locator('[data-a="activity:delivery"]').tap();
await mobile.getByRole("button", { name: "Закрытая локация" }).tap();
const trackRequirement = mobile.getByText("Пройди этап 3", { exact: true });
if (!(await trackRequirement.isVisible())) fail("Touch did not open the next location requirement");
const distantTrack = await mobile.getByRole("img", { name: "Закрытая локация" }).first().boundingBox();
await mobile.touchscreen.tap(distantTrack.x + distantTrack.width / 2, distantTrack.y + distantTrack.height / 2);
if (!(await trackRequirement.isVisible())) fail("Touch on a later location replaced the current requirement");
await mobile.locator('[data-a="back"]').tap();
await mobile.locator('[data-a="career"]').tap();
await mobile.locator(".career-mast nav button:enabled").and(mobile.getByRole("button", {name: "Закрытая глава"})).tap();
if (!(await mobile.getByText("Пройди этап 3", { exact: true }).isVisible()) || await mobile.locator(".career-launch").count()) {
  fail("Touch on the next chapter did not show just its requirement");
}

const secondTab = await mobileContext.newPage();
await secondTab.goto(`http://127.0.0.1:${port}/`);
await secondTab.getByRole("heading", { name: "Игра открыта в другой вкладке" }).waitFor();
await secondTab.getByRole("button", { name: "Ждать освобождения" }).click();
await mobile.close();
await secondTab.locator(".home-career").waitFor();
const displayedMoney = await secondTab.locator(".home-career > span").first().textContent();
const restoredMoney = await secondTab.evaluate(() => window.__gameDebug.profile().money);
if (restoredMoney !== saved.money) fail("The next tab did not load the latest progress");
if (displayedMoney !== `₽${formatCompactNumber(saved.money)}`) fail("The next tab did not show the compact balance");
if (await secondTab.locator('[data-a="event-dismiss"]').isVisible()) await secondTab.locator('[data-a="event-dismiss"]').tap();
await secondTab.locator('[data-a="profile"]').tap();
const row = secondTab.locator(".record-row").filter({ hasText: "Drift Trial" });
if (!(await row.getByText(/Toyota AE86 Sprinter/).isVisible()) || !(await row.getByText("260 очк.").isVisible())) {
  fail("Migrated records did not show the car name and score unit");
}
if (await secondTab.locator(".record-row").filter({ hasText: "Time Attack" }).count()) fail("Malformed time record reached the UI");
await mobileContext.close();

// A fresh career can lose three separate patrols, submit a record and retry.
const radioPage = await browser.newPage({ ...renderOptions, viewport: { width: 1000, height: 620 } });
await radioPage.addInitScript(() => {
  localStorage.setItem("delivery-drift-86-save-v2", '{"economyVersion":1,"money":76074,"carId":"ae86","ownedCars":["ae86"]}');
});
radioPage.on("pageerror", (error) => consoleErrors.push(String(error)));
await radioPage.goto(`http://127.0.0.1:${port}/`);
await radioPage.locator('[data-a="event-dismiss"]').click();
await radioPage.evaluate(() => window.__gameDebug.damageTest());
await radioPage.locator('[data-a="play"]').click();
await radioPage.locator('[data-a="activity:radio-silence"]').click();
await radioPage.locator('[data-a="map:tokyo"]').click();
await radioPage.locator("dialog.tutorial[open]").waitFor();
const radioStart = await radioPage.evaluate(() => {
  const debug = window.__gameDebug;
  return { hp: debug.hp(), mode: debug.mode(), phase: debug.radio().phase, time: debug.radio().timeLeft };
});
if (radioStart.hp !== 100 || radioStart.mode !== "radio-silence" || radioStart.phase !== "transmitter" || radioStart.time !== 120 ||
  await radioPage.locator(".hud-cargo").isVisible()) fail(`Invalid Radio Silence start: ${JSON.stringify(radioStart)}`);
await radioPage.locator('[data-a="tut-ok"]').click();
await waitForRaceStart(radioPage);
await radioPage.keyboard.down("KeyW");
await radioPage.waitForFunction(() => window.__gameDebug.radio()?.phase === "pursuit");
await radioPage.keyboard.up("KeyW");
await radioPage.screenshot({ path: join(SHOTS, "mode-radio-silence-hud.png") });
for (let wave = 0; wave < 3; wave++) {
  if (wave > 0) {
    await radioPage.evaluate(() => {
      const debug = window.__gameDebug;
      const { x, z } = debug.radio().target;
      debug.teleport(x, z);
    });
    await radioPage.waitForFunction(() => window.__gameDebug.policeActive());
  }
  await radioPage.evaluate(() => {
    const debug = window.__gameDebug;
    const { x, z } = debug.radio().cache;
    debug.teleport(x, z);
  });
  await radioPage.waitForFunction(() => window.__gameDebug.radio()?.carryingPacket);
  await radioPage.evaluate(() => {
    const debug = window.__gameDebug;
    const { x, z } = debug.radio().target;
    debug.teleport(x, z);
  });
  await radioPage.waitForFunction((expected) => window.__gameDebug.radio()?.escapes === expected, wave + 1);
  if (await radioPage.evaluate(() => window.__gameDebug.policeActive())) fail("Patrol stayed active after reaching the safe zone");
}
await radioPage.locator(".result.ok").waitFor();
await radioPage.screenshot({ path: join(SHOTS, "mode-radio-silence-result.png") });
const radioSave = await radioPage.evaluate(async () => (await window.__gameDebug.savedProfile()));
if (radioSave.stats.escapes !== 3 || radioSave.deliveries !== 0 || !radioSave.unlockedAch.includes("escapee") ||
  radioSave.totalEarn !== scaleMoney(1300) || !(radioSave.records["tokyo:radio-silence:ae86"] >= 1250)) {
  fail("Radio Silence did not persist three escapes, the gold payout and the record");
}
await radioPage.locator('[data-a="replay"]').click();
if (await radioPage.evaluate(() => window.__gameDebug.radio().escapes !== 0) || await radioPage.locator("dialog.tutorial[open]").count()) {
  fail("Radio Silence replay reused progress or repeated the tutorial");
}
await waitForRaceStart(radioPage);
await radioPage.evaluate(() => window.__gameDebug.setElapsedForTest(120));
await radioPage.locator(".result.bad").waitFor();
if ((await radioPage.evaluate(() => window.__gameDebug.profile().money)) !== radioSave.money) fail("A timed-out attempt paid a reward");
await radioPage.locator('[data-a="garage"]').click();
if (await radioPage.evaluate(() => window.__gameDebug.radio() !== null || window.__gameDebug.hp() === 100)) {
  fail("Leaving Radio Silence did not restore the career car");
}
await radioPage.close();

// A fresh career can play the authored contract, share it, and return to its own car.
const nevaPage = await browser.newPage({ ...renderOptions, viewport: { width: 1000, height: 650 } });
await nevaPage.addInitScript(() => {
  localStorage.setItem("delivery-drift-86-save-v2", '{"economyVersion":1,"money":76074,"carId":"ae86","ownedCars":["ae86"]}');
});
nevaPage.on("pageerror", (error) => consoleErrors.push(String(error)));
await nevaPage.goto(`http://127.0.0.1:${port}/`);
await nevaPage.locator('[data-a="event-dismiss"]').click();
await nevaPage.locator('[data-a="play"]').click();
await nevaPage.locator('[data-a="neva"]').click();
await nevaPage.locator(".neva-brief").waitFor();
await nevaPage.screenshot({ path: join(SHOTS, "neva-briefing.png") });
await nevaPage.locator('[data-a="start-neva"]').click();
await nevaPage.locator("dialog.tutorial[open]").waitFor();
const trial = await nevaPage.evaluate(async () => {
  const debug = window.__gameDebug;
  const save = (await window.__gameDebug.savedProfile());
  return { map: debug.mapId(), car: debug.neva()?.car, selected: save.mapId, elapsed: debug.modeState().elapsed };
});
if (trial.map !== "spb" || trial.car !== "vaz2107turbo" || trial.selected !== "tokyo" || trial.elapsed !== 0) {
  fail(`The fresh career did not receive an isolated contract car and route: ${JSON.stringify(trial)}`);
}
await nevaPage.waitForFunction(() => {
  const visual = window.__gameDebug.turboVisual();
  return visual.wing && visual.wheels.every(Boolean);
});
await nevaPage.locator('[data-a="tut-ok"]').click();
await waitForRaceStart(nevaPage);
await nevaPage.keyboard.down("KeyW");
await nevaPage.keyboard.down("KeyA");
await nevaPage.waitForFunction(() => {
  const [front, , rear] = window.__gameDebug.turboVisual().wheels;
  return Math.abs(front.steer) > 0.05 && Math.abs(rear.steer) < 0.01 && Math.abs(front.spin) > 0.15;
});
await nevaPage.keyboard.up("KeyA");
await nevaPage.keyboard.up("KeyW");
await verifyRoadside(nevaPage, [2, 3]);
await nevaPage.screenshot({ path: join(SHOTS, "neva-course.png") });

await nevaPage.evaluate(() => {
  const debug = window.__gameDebug;
  // These samples exercise both gate transitions and the persisted finish separately from input timing.
  for (const [[x0, z0], bend, exit] of [[[17, 58], [0, 58], [0, 74]], [[0, 133], [0, 145], [-15, 145]]]) {
    let x = x0;
    let z = z0;
    for (const [tx, tz] of [bend, exit]) {
      const fromX = x;
      const fromZ = z;
      for (let i = 1; i <= 30; i++) {
        const nx = fromX + (tx - fromX) * i / 30;
        const nz = fromZ + (tz - fromZ) * i / 30;
        debug.driveNevaStepForTest(x, z, nx, nz, 12, 7, true);
        x = nx;
        z = nz;
      }
    }
  }
  debug.setElapsedForTest(15);
  const dest = debug.orderDest();
  debug.teleport(dest.x, dest.z);
});
await nevaPage.locator(".result.ok").waitFor();
if (!(await nevaPage.getByText(`за занос +₽${formatCompactNumber(2 * scaleMoney(160))}`, {exact:false}).isVisible())) fail("Both clean sectors did not pay their bonus");
const resultSave = await nevaPage.evaluate(async () => (await window.__gameDebug.savedProfile()));
if (resultSave.deliveries !== 1 || !resultSave.neva.mastered || !resultSave.unlockedAch.includes("neva-master") ||
    resultSave.carId !== "ae86" || resultSave.ownedCars.length !== 2) fail("The contract did not save its reward and preserve the original garage");
await nevaPage.locator('[data-a="share-neva"]').click();
const shared = await nevaPage.getByRole("textbox", { name: "Ссылка на вызов" }).inputValue();
const link = new URL(shared);
if (link.searchParams.get("challenge") !== "neva-v1" || Number(link.searchParams.get("score")) !== resultSave.neva.bestScore) {
  fail("The share link did not carry the contract version and score");
}
await nevaPage.locator('[data-a="replay"]').click();
if ((await nevaPage.evaluate(() => window.__gameDebug.neva()?.cleanSectors)) !== 0 ||
    await nevaPage.locator("dialog.tutorial[open]").count()) fail("Contract replay did not reset its sectors or repeated the tutorial");
await waitForRaceStart(nevaPage);
await nevaPage.evaluate(() => window.__gameDebug.setCargoForTest(0));
await nevaPage.locator(".result.bad").waitFor();
if ((await nevaPage.evaluate(() => window.__gameDebug.profile().money)) !== resultSave.money) fail("Failed contract paid a bonus");
await nevaPage.locator('[data-a="garage"]').click();
if ((await nevaPage.evaluate(() => window.__gameDebug.mapId())) !== "tokyo" ||
    !(await nevaPage.locator(".garage").getByText(/Toyota AE86 Sprinter/).first().isVisible())) fail("Leaving the contract did not restore the career car and world");
await nevaPage.close();

const rival = await browser.newPage({ ...renderOptions, hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
await rival.addInitScript(() => {
  localStorage.setItem("delivery-drift-86-save-v2", '{"economyVersion":1,"money":76074,"carId":"ae86","ownedCars":["ae86"]}');
});
rival.on("pageerror", (error) => consoleErrors.push(String(error)));
await rival.goto(link.href);
await rival.getByText(`Результат друга · ${resultSave.neva.bestScore} очк.`).waitFor();
await rival.locator('[data-a="start-neva"]').tap();
await rival.locator('[data-a="tut-ok"]').tap();
await waitForRaceStart(rival);
await rival.evaluate(() => {
  const debug = window.__gameDebug;
  const dest = debug.orderDest();
  debug.setElapsedForTest(20);
  debug.teleport(dest.x, dest.z);
});
await rival.locator(".result.ok").waitFor();
if (!(await rival.getByText(/До результата друга/).isVisible())) fail("The mobile challenge did not compare the safe finish with its target");
await rival.close();

// 5) Zero console errors
if (consoleErrors.length) fail(`${consoleErrors.length} console error(s): ${consoleErrors[0]}`);

await browser.close();
server.close();
console.log(`VERIFY OK: render/enter/direction/pause/console all passed; ${tokyoBuildingCount} Tokyo buildings, ${yokohamaBuildingCount} Yokohama buildings; screenshots in verification-shots/`);
