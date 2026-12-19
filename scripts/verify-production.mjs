import { assertProductionBoundary } from "./verify-production-boundary.mjs";
import { graphicsArgs } from "./verification-graphics.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values } = parseArgs({
  options: {
    dist: { type: "string" },
    release: { type: "string", default: "legacy" },
    hashes: { type: "string" },
  },
});
if (!values.dist || !["legacy", "season"].includes(values.release)) {
  throw new Error("Usage: node scripts/verify-production.mjs --dist <directory> [--release legacy|season] [--hashes <file>]");
}
const dist = resolve(values.dist);
await assertProductionBoundary(dist);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

async function fingerprint(directory = dist) {
  const entries = await readdir(directory, { withFileTypes: true });
  const lines = [];
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)) {
    const path = join(directory, entry.name);
    if (path === hashesFile) continue;
    if (entry.isDirectory()) {
      lines.push(...await fingerprint(path));
    } else {
      assert(entry.isFile(), `Expected a regular file in dist: ${path}`);
      const name = relative(dist, path);
      assert(!/[\r\n\\]/.test(name), `Cannot record a fingerprint for ${name}`);
      const sha = createHash("sha256").update(await readFile(path)).digest("hex");
      lines.push(`${sha}  ${name}`);
    }
  }
  return lines;
}

const hashesFile = values.hashes && resolve(values.hashes);
assert(!hashesFile?.startsWith(dist + sep) || hashesFile === join(dist, "SHA256SUMS"),
  "Inside dist, write fingerprints to SHA256SUMS");
const entryHtml = await readFile(join(dist, "index.html"), "utf8");
assert(entryHtml.length > 0);
if (values.release === "season") {
  assert.match(entryHtml, /<title>Delivery Drift<\/title>/);
  assert.match(entryHtml, /href="\.\/delivery-drift\.svg"/);
  assert.doesNotMatch(entryHtml, /<em>\s*86<\/em>/);
  assert.match(await readFile(join(dist, "ASSET-CREDITS.txt"), "utf8"), /SRT Performance/);
  assert.match(await readFile(join(dist, "dependency-licenses.md"), "utf8"), /three/i);
}
assert((await readFile(join(dist, "asset-worker.js"))).length > 0);
const before = await fingerprint();
let blockedPattern;
const failedRequests = new Set();
const loadedRequests = new Set();
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (blockedPattern?.test(pathname)) {
      failedRequests.add(pathname);
      res.writeHead(503, { "cache-control": "no-store" }).end();
      return;
    }
    const path = resolve(dist, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!path.startsWith(dist + sep)) {
      res.writeHead(403).end();
      return;
    }
    const data = await readFile(path);
    loadedRequests.add(pathname);
    res.writeHead(200, {
      "content-type": mime[extname(path)] ?? "application/octet-stream",
      "cache-control": "no-cache",
    }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});

async function startPlaying(page) {
  if (values.release === "season") {
    await page.getByRole("heading", { name: "Delivery Drift", exact: true }).waitFor();
    await page.getByRole("button", { name: "Начать смену", exact: true }).click();
    await page.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
    await page.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
    await page.getByRole("button", { name: "На старт", exact: true }).click();
    await page.locator(".hud[data-season]").waitFor();
  } else {
    await page.locator('[data-a="event-dismiss"]').click();
    await page.getByRole("heading", { name: "DELIVERY DRIFT 86", exact: true }).waitFor();
    await page.locator('[data-a="play"]').click();
    await page.locator('[data-a="activity:delivery"]').click();
    await page.locator('[data-a="map:tokyo"]').click();
    await page.locator('dialog.tutorial[open] [data-a="tut-ok"]').click();
    await page.locator('.hud[data-mode="delivery"]').waitFor();
  }
  await page.locator(".race-countdown").waitFor({ state: "hidden", timeout: 150000 });
  await page.keyboard.down("ArrowUp");
  try {
    await page.waitForFunction(() => Number.parseInt(document.querySelector(".hud-speed")?.textContent ?? "", 10) > 10);
  } finally {
    await page.keyboard.up("ArrowUp");
  }
  assert.equal(await page.locator(".hud").count(), 1);
  assert.equal(await page.locator("#game-canvas").count(), 1);
}

async function startWithFailure(browser, origin, extension, failedAttempts) {
  const failEngine = extension === "css" && values.release === "season";
  failedRequests.clear();
  loadedRequests.clear();
  blockedPattern = new RegExp(`^/assets/main-[a-zA-Z0-9_-]+\\.${extension}$`);
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 0.75 });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (response.status() >= 400 && !(response.status() === 503 && failedRequests.has(new URL(response.url()).pathname))) {
        errors.push(`HTTP ${response.status()} for ${response.url()}`);
      }
    });
    let navigations = 0;
    const isDocumentRequest = request => request.isNavigationRequest() && request.frame() === page.mainFrame();
    page.on("request", request => { if (isDocumentRequest(request)) navigations++; });
    await page.goto(origin, { waitUntil: "commit" });
    const retry = page.getByRole("button", { name: "Повторить загрузку", exact: true });
    const title = values.release === "season" ? "Delivery Drift" : "Delivery Drift 86";
    for (let attempt = 1; attempt <= failedAttempts; attempt++) {
      await retry.waitFor();
      assert.equal(await page.title(), title);
      assert.equal(await page.getByRole("heading", { name: new RegExp("^" + title + "$", "i") }).getAttribute("id"), "startup-brand");
      assert.equal(navigations, attempt);
      assert.equal(failedRequests.size, 1, `Expected to block the actual main ${extension.toUpperCase()} asset`);
      assert.equal(await page.locator("#game-canvas").count(), 0);
      if (attempt === failedAttempts) {
        blockedPattern = failEngine ? /^\/assets\/game-[a-zA-Z0-9_-]+\.js$/ : undefined;
      }
      const reloaded = page.waitForEvent("request", isDocumentRequest);
      // Queue a second activation while the first click is still dispatching.
      if (attempt === 1 && failedAttempts > 1) {
        await retry.evaluate(button => button.addEventListener("click", () => button.click(), { once: true }));
      }
      await retry.click();
      await reloaded;
    }
    await page.locator("#startup-loading").waitFor({ state: "hidden" });
    assert.equal(navigations, failedAttempts + 1);
    for (const path of failedRequests) {
      if (!blockedPattern?.test(path)) assert(loadedRequests.has(path), `Retry never loaded ${path}`);
    }
    assert.equal(await page.evaluate(() => "__gameDebug" in window), false, "Expected production without diagnostic hooks");
    console.log("Verified recovery from failed", extension.toUpperCase(), "in", values.release);
    if (failEngine) {
      // Exercise the new split instead of driving K01 twice. The menu and
      // story should work even if the deferred engine chunk is unavailable.
      await page.getByRole("button", { name: "Начать смену", exact: true }).click();
      await page.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
      const reload = page.getByRole("button", { name: "Перезагрузить", exact: true });
      await reload.waitFor();
      const engine = [...failedRequests].find(path => blockedPattern.test(path));
      assert(engine, "Expected to suppress the deferred game chunk");
      assert(![...loadedRequests].some(path => /\.glb$/.test(path)), "Menu requested a 3D model");
      blockedPattern = undefined;
      await reload.click();
      await page.getByRole("heading", { name: "Delivery Drift", exact: true }).waitFor();
      await page.waitForFunction(path => performance.getEntriesByName(location.origin + path).length > 0, engine);
      assert(loadedRequests.has(engine), "Expected to recover the engine chunk");
      console.log("Verified menu and recovery after deferred engine failure");
    } else {
      await startPlaying(page);
      console.log("Accelerated through the HUD after retry");
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

let browser;
try {
  await new Promise((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: graphicsArgs,
  });
  await startWithFailure(browser, origin, "js", 2);
  await startWithFailure(browser, origin, "css", 1);
  assert.deepEqual(await fingerprint(), before, "The supplied dist changed during the production smoke");
  const sums = before.join("\n") + "\n";
  if (hashesFile) await writeFile(hashesFile, sums);
  console.log(`PRODUCTION VERIFY OK (${values.release}) ${createHash("sha256").update(sums).digest("hex")} ${dist}`);
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
