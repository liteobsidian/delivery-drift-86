/** Measure an immutable verification-mode Season build. Chromium and Playwright must be installed. */
import { graphicsArgs } from "./verification-graphics.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, extname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";

const [buildPath, reportPath] = process.argv.slice(2);
if (!buildPath || !reportPath) {
  throw new Error("Usage: node scripts/measure-season-performance.mjs <built-asset-dir> <report-json> [--soak]");
}
const root = resolve(buildPath);
const renderedSoak = process.argv.includes("--rendered-soak");
const soak = renderedSoak || process.argv.includes("--soak");
const types = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2",
  ".glb": "model/gltf-binary", ".wasm": "application/wasm", ".oga": "audio/ogg", ".ogg": "audio/ogg",
};
const bodyCache = new Map();
const httpTotals = { requests: 0, bytes: 0, byExtension: {} };
const server = createServer(async (req, res) => {
  try {
    const target = new URL(req.url, "http://localhost");
    const path = resolve(root, "." + decodeURIComponent(target.pathname === "/" ? "/index.html" : target.pathname));
    if (path !== root && !path.startsWith(root + "/")) {
      res.writeHead(404).end();
      return;
    }
    const ext = extname(path);
    let response = bodyCache.get(path);
    if (!response) {
      const bytes = await readFile(path);
      response = { bytes, gzip: [".html", ".js", ".css", ".json", ".svg"].includes(ext) ? gzipSync(bytes) : undefined };
      bodyCache.set(path, response);
    }
    const gzip = req.headers["accept-encoding"]?.includes("gzip") && response.gzip;
    const body = gzip || response.bytes;
    httpTotals.requests++;
    httpTotals.bytes += body.length;
    httpTotals.byExtension[ext] = (httpTotals.byExtension[ext] ?? 0) + body.length;
    res.writeHead(200, {
      "Content-Type": types[ext] ?? "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": path.startsWith(join(root, "assets") + "/") ? "public, max-age=31536000, immutable" : "no-cache",
      ...(gzip ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolveListen => server.listen(0, "127.0.0.1", resolveListen));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: [...graphicsArgs, "--renderer-process-limit=1"] });
const report = { build: root, browser: browser.version(), renderer: "", bytes: {}, startup: [], frames: {}, worldSwitches: [], soak: [] };

const btn = (page, name) => page.getByRole("button", { name, exact: true });
const memory = async (cdp, collect = false) => {
  if (collect) await cdp.send("HeapProfiler.collectGarbage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const tracked = ["JSHeapUsedSize", "JSHeapTotalSize", "Nodes", "Documents", "JSEventListeners"];
  return Object.fromEntries(metrics.filter(metric => tracked.includes(metric.name)).map(({ name, value }) => [name, value]));
};
const appReady = async page => {
  await page.getByRole("button", { name: /^(Начать|Продолжить) смену$/ }).waitFor();
  await page.locator("#startup-loading").waitFor({ state: "hidden" });
};
const createPage = async (settings = {}) => {
  const page = await browser.newPage({ viewport: settings.viewport ?? { width: 800, height: 450 }, reducedMotion: "reduce", serviceWorkers: settings.serviceWorkers ?? "allow" });
  page.setDefaultTimeout(45000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Network.enable");
  return { page, cdp };
};
async function startK01(page) {
  await page.getByRole("button", { name: /^(Начать|Продолжить) смену$/ }).click();
  const next = await Promise.race([
    btn(page, "Пропустить сцену").waitFor().then(() => "skip"),
    btn(page, "На старт").waitFor().then(() => "start"),
  ]);
  if (next === "skip") await btn(page, "Пропустить сцену").click();
  await btn(page, "На старт").click();
  await page.waitForFunction(() => window.__gameDebug?.seasonDrivingState()?.phase === "running");
}
async function abandon(page) {
  await page.keyboard.press("Escape");
  await btn(page, "Отменить заезд").click();
  await appReady(page);
}
async function browserIdentity(page) {
  return page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const label = gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return label ?? "WebGL2 unavailable";
  });
}
async function startup() {
  for (const slow of [false, true]) {
    const { page, cdp } = await createPage();
    if (slow) await cdp.send("Network.emulateNetworkConditions", {
      offline: false, latency: 80, downloadThroughput: 15_000_000 / 8, uploadThroughput: 15_000_000 / 8,
    });
    for (const warm of [false, true]) {
      const before = structuredClone(httpTotals);
      if (warm) await page.reload({ waitUntil: "domcontentloaded" });
      else await page.goto(origin, { waitUntil: "domcontentloaded" });
      await appReady(page);
      const readyMs = await page.evaluate(performanceReady);
      const menuResources = await page.evaluate(() => performance.getEntriesByType("resource")
        .map(row => ({ file: new URL(row.name).pathname.split("/").pop(), bytes: row.transferSize, elapsedMs: Math.round(row.responseEnd) })));
      const menuNetworkBytes = httpTotals.bytes - before.bytes;
      await startK01(page);
      const start = await page.evaluate(() => window.__gameDebug.seasonDrivingState().x);
      await page.keyboard.down("ArrowUp");
      await page.waitForFunction(previous => window.__gameDebug.seasonDrivingState().x > previous + 0.3, start);
      await page.keyboard.up("ArrowUp");
      report.startup.push({
        network: slow ? "15Mbps/80ms Chromium CDP" : "unthrottled loopback", cache: warm ? "warm" : "cold",
        menuMs: readyMs, k01ControlMs: await page.evaluate(performanceReady),
        menuResourceEntries: menuResources.length, menuNetworkBytes,
        networkRequestsThroughControl: httpTotals.requests - before.requests, networkBytesThroughControl: httpTotals.bytes - before.bytes,
        menuResources,
        controlResources: await page.evaluate(() => performance.getEntriesByType("resource").map(row => new URL(row.name).pathname.split("/").pop())),
        memory: await memory(cdp),
      });
      if (!slow && !warm) {
        report.renderer = await browserIdentity(page);
        report.frames = await frameSample(page);
      }
      await abandon(page);
    }
    await page.close();
  }
}
function performanceReady() { return Math.round(performance.now()); }
async function frameSample(page) {
  return page.evaluate(() => new Promise(resolve => {
    const gaps = [];
    let last, first;
    const sample = now => {
      if (last !== undefined) gaps.push(now - last);
      last = now;
      first ??= now;
      if (gaps.length < 120 && now - first < 8000) return requestAnimationFrame(sample);
      gaps.sort((a, b) => a - b);
      const pct = n => gaps[Math.max(0, Math.ceil(gaps.length * n) - 1)];
      resolve({ frames: gaps.length, elapsedMs: Math.round(now - first), p50Ms: pct(0.5), p95Ms: pct(0.95),
        maxMs: gaps.at(-1), changeDuringSampling: window.__gameDebug.seasonDrivingState()?.phase });
    };
    requestAnimationFrame(sample);
  }));
}

async function seedTimingState(page, fixture) {
  await page.evaluate(async fixture => {
    const req = operation => new Promise((ok, no) => {
      operation.onsuccess = () => ok(operation.result);
      operation.onerror = () => no(operation.error);
    });
    const db = await req(indexedDB.open("delivery-drift-profile"));
    try {
      const tx = db.transaction("profiles", "readwrite");
      const done = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = no; tx.onerror = no; });
      const base = await req(tx.objectStore("profiles").get("local"));
      if (fixture === "city-switches") {
        base.career.completedMissionIds = ["K", "S"].flatMap(prefix =>
          Array.from({ length: 6 }, (_, index) => `${prefix}0${index + 1}`));
        base.career.invitationId = "Q01";
      } else if (fixture === "tokyo") {
        base.career.completedMissionIds = ["K", "S", "Q", "P", "Y"].flatMap(prefix =>
          Array.from({ length: 6 }, (_, index) => `${prefix}0${index + 1}`));
        base.career.invitationId = "T01";
      } else base.story.eventIds = ["K-D"];
      base.story.choices["state:K-A"] = "skipped";
      base.revision++;
      await req(tx.objectStore("profiles").put(base, "local"));
      await done;
    } finally { db.close(); }
  }, fixture);
}

async function threeSwitches() {
  const { page, cdp } = await createPage({ viewport: { width: 640, height: 360 } });
  await page.goto(origin);
  await appReady(page);
  // Measure world initialization independently of the twelve preceding missions.
  await seedTimingState(page, "city-switches");
  await page.reload();
  await appReady(page);
  report.worldSwitches.push({ phase: "before", memory: await memory(cdp, true) });
  for (const city of ["krasnodar", "sochi", "kazan", "krasnodar"]) {
    await btn(page, "Работа").click();
    await page.getByRole("combobox", { name: "Город" }).selectOption(city);
    await page.getByRole("button", { name: "Выбрать предложение", exact: true }).first().click();
    await btn(page, "Принять заказ").click();
    const started = Date.now();
    await btn(page, "На старт").click();
    await page.waitForFunction(() => window.__gameDebug?.seasonDrivingState()?.phase === "running");
    const state = await page.evaluate(() => ({
      city: window.__gameDebug.mapId(), cache: window.__gameDebug.worldCacheSize(),
      atlasObjects: window.__gameDebug.scene.getObjectByName(`world-${window.__gameDebug.mapId()}`)?.children.length,
    }));
    assert.equal(state.city, city);
    report.worldSwitches.push({ ...state, msIncludingCountdown: Date.now() - started, memory: await memory(cdp, true) });
    await abandon(page);
  }
  await page.close();
}

async function missingIllustration() {
  const { page } = await createPage({ serviceWorkers: "block" });
  let refused = 0;
  await page.route(/\.webp$/, route => { refused++; return route.fulfill({ status: 404 }); });
  await page.goto(origin);
  await appReady(page);
  await seedTimingState(page, "photo-choice");
  await page.reload();
  await appReady(page);
  await page.getByRole("button", { name: /^(Начать|Продолжить) смену$/ }).click();
  await btn(page, "Дальше").click();
  await page.getByText("Я теперь с Костяном, ты с Алёнкой.", { exact: false }).waitFor();
  await btn(page, "Дальше").click();
  await btn(page, "Добавить кадр Сони").waitFor();
  await btn(page, "Оставить запись клуба").click();
  await page.getByText(/Сочи подтвердил площадку/).waitFor();
  assert.ok(refused > 0);
  report.missingIllustration = { refused, subtitleAndChoiceAvailable: true };
  await page.close();
}

async function optionalTokyoAssets() {
  const { page } = await createPage({ viewport: { width: 640, height: 360 } });
  await page.goto(origin);
  await appReady(page);
  await seedTimingState(page, "tokyo");
  await page.reload();
  await appReady(page);
  await startK01(page);
  assert.equal(await page.evaluate(() => window.__gameDebug.mapId()), "tokyo");
  await page.waitForFunction(() => window.__gameDebug.scene.getObjectByName("tokyo-midrise-models")?.children.length > 0);
  report.tokyoAssets = await page.evaluate(() => ({
    meshes: window.__gameDebug.scene.getObjectByName("tokyo-midrise-models").children.length,
    loaded: performance.getEntriesByType("resource").map(row => row.name.split("/").pop())
      .filter(name => name.startsWith("midrise-asset-") || name.endsWith(".b64")),
  }));
  assert.ok(report.tokyoAssets.loaded.some(file => file.startsWith("midrise-asset-")));
  await page.close();
}

async function wallSoak() {
  const viewport = renderedSoak ? { width: 960, height: 540 } : { width: 640, height: 360 };
  const { page, cdp } = await createPage({ viewport });
  if (!renderedSoak) await page.addInitScript(() => {
    // Drop raster work to keep the timer, physics, layout, renderer traversal and memory under moderate load.
    for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
      WebGL2RenderingContext.prototype[method] = () => {};
    }
  });
  await page.goto(origin);
  await appReady(page);
  report.renderer = await browserIdentity(page);
  if (renderedSoak) await page.evaluate(() => {
    window.sampleDriveFrames = false;
    window.driveFrameIntervals = [];
    let last;
    function frame(now) {
      if (window.sampleDriveFrames && last !== undefined) window.driveFrameIntervals.push(now - last);
      last = window.sampleDriveFrames ? now : undefined;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  const goalMs = 15 * 60 * 1000;
  const started = Date.now(), limit = started + (renderedSoak ? 2 * goalMs : goalMs);
  let attempts = 0, simulationMs = 0;
  while (Date.now() < limit && (!renderedSoak || simulationMs < goalMs)) {
    await startK01(page);
    attempts++;
    await page.evaluate(() => {
      const input = {
        steer: 0, throttle: 0, brake: 0, reverse: 0, handbrake: false, nitro: false,
      };
      window.__gameDebug.setSeasonPilot(({ tick, car }) => {
        if (car.pos.x < -122 && tick % 480 < 240) return { ...input, throttle: 0.35 };
        if (car.pos.x > -143 && tick % 480 >= 240) return { ...input, reverse: 0.35 };
        return { ...input, brake: 0.65 };
      });
    });
    if (renderedSoak) await page.evaluate(() => { window.sampleDriveFrames = true; });
    const attemptStarted = Date.now();
    while (Date.now() - attemptStarted < 45000 && Date.now() < limit) {
      await page.waitForTimeout(Math.min(10000, Math.max(50, limit - Date.now())));
      const state = await page.evaluate(() => window.__gameDebug.seasonDrivingState());
      report.soak.push({ wallMs: Date.now() - started, attempts, x: state?.x, phase: state?.phase, memory: await memory(cdp) });
      await writeFile(reportPath, JSON.stringify(report, null, 2));
      if (state?.phase !== "running") break;
    }
    if (renderedSoak) await page.evaluate(() => { window.sampleDriveFrames = false; });
    simulationMs += Date.now() - attemptStarted;
    await abandon(page);
  }
  report.soakDuration = { wallMs: Date.now() - started, attempts, activeAttemptWallMs: simulationMs };
  if (renderedSoak) {
    assert(simulationMs >= goalMs, "The rendered session did not reach 15 minutes of active attempts");
    report.renderedDrive = await page.evaluate(() => {
      const frames = window.driveFrameIntervals.sort((a, b) => a - b);
      const pct = fraction => frames[Math.ceil(frames.length * fraction) - 1];
      return { samples: frames.length, viewport: [innerWidth, innerHeight], p50Ms: pct(0.5), p95Ms: pct(0.95),
        maxMs: frames.at(-1), sampledMs: frames.reduce((sum, duration) => sum + duration, 0) };
    });
  }
  report.soakFinalMemory = await memory(cdp, true);
  await page.close();
}

try {
  const files = await readdir(root, { recursive: true });
  const sha = createHash("sha256");
  for (const name of files.sort()) {
    const path = join(root, name);
    const info = await stat(path);
    if (!info.isFile()) continue;
    const ext = extname(name) || basename(name);
    report.bytes[ext] = (report.bytes[ext] ?? 0) + info.size;
    sha.update(relative(root, path)).update("\0").update(await readFile(path)).update("\0");
  }
  report.artifactSha256 = sha.digest("hex");
  if (soak) await wallSoak();
  else if (process.argv.includes("--asset-smoke-only")) {
    await missingIllustration();
    await optionalTokyoAssets();
  } else {
    await startup();
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    await threeSwitches();
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    await missingIllustration();
    if (process.argv.includes("--verify-city-assets")) {
      for (const trial of report.startup) {
        assert.ok(!trial.controlResources.some(name => name.startsWith("midrise-asset-") || name.startsWith("police-")));
      }
      await optionalTokyoAssets();
    }
  }
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(`Wrote ${reportPath}`);
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
