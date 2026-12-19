// Run with a published URL or a built dist directory. The local server shares
// a 5 Mbit/s budget across all requests, including worker fetches (100 ms RTT).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";
import { graphicsArgs } from "./verification-graphics.mjs";

const [target = "dist", output = "startup", mode] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let server;
const transfers = [];

async function serve(root) {
  let available = 0;
  server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://localhost").pathname;
    const path = resolve(root, name === "/" ? "index.html" : "." + name);
    if (!path.startsWith(root + sep)) return res.writeHead(403).end();
    try {
      const ext = extname(path);
      let body = await readFile(path);
      const headers = { "content-type": types[ext] || "application/octet-stream" };
      if ([".js", ".css", ".html", ".svg"].includes(ext)) {
        body = gzipSync(body);
        headers["content-encoding"] = "gzip";
      }
      transfers.push({ name, bytes: body.length });
      await delay(100);
      res.writeHead(200, headers);
      for (let pos = 0; pos < body.length && !res.destroyed; pos += 16384) {
        const part = body.subarray(pos, pos + 16384);
        available = Math.max(performance.now(), available) + part.length / 625;
        await delay(available - performance.now());
        res.write(part);
      }
      res.end();
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  return "http://127.0.0.1:" + server.address().port + "/";
}

const browser = await chromium.launch({ args: graphicsArgs });
try {
  const url = /^https?:/.test(target) ? target : await serve(resolve(target));
  const page = await browser.newPage({ viewport: { width: 812, height: 375 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(75000);
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 400) errors.push(r.url() + " " + r.status()); });
  await page.addInitScript(() => {
    const times = window.startupTimes = {};
    const mark = key => { times[key] ??= Math.round(performance.now()); };
    window.longTasks = [];
    new PerformanceObserver(list => {
      for (const task of list.getEntries()) window.longTasks.push([Math.round(task.startTime), Math.round(task.duration)]);
    }).observe({ type: "longtask", buffered: true });
    const check = () => {
      if (!times.menu && document.querySelector(".dispatch-home-ticket button:enabled") && document.querySelector("#startup-loading")?.hidden) mark("menu");
      if (!times.brief && document.querySelector(".dispatch-brief")) mark("brief");
      if (!times.hud && document.querySelector(".hud[data-season]")) mark("hud");
    };
    new MutationObserver(check).observe(document, { childList: true, attributes: true, subtree: true, attributeFilter: ["hidden", "disabled", "data-season"] });
    document.addEventListener("load", e => { if (e.target.matches?.(".shift-home-art")) mark("art"); }, true);
    document.addEventListener("click", e => {
      const text = e.target.closest("button")?.textContent;
      if (text?.includes("Начать смену")) mark("shift");
      if (text?.includes("На старт")) mark("start");
    }, true);
    // Observe real calls to the default framebuffer. No synthetic ticks or skipped draws.
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawElements, bind = proto.bindFramebuffer;
    const offscreen = new WeakSet();
    proto.bindFramebuffer = function (target, buffer) {
      if (target !== this.READ_FRAMEBUFFER) {
        if (buffer) offscreen.add(this);
        else offscreen.delete(this);
      }
      return bind.call(this, target, buffer);
    };
    proto.drawElements = function (...args) {
      const result = draw.apply(this, args);
      if (times.hud && this.canvas.id === "game-canvas" && !offscreen.has(this)) {
        proto.drawElements = draw;
        proto.bindFramebuffer = bind;
        requestAnimationFrame(() => mark("frame"));
      }
      return result;
    };
  });
  const result = { url, errors };
  async function snapshot(step) {
    result[step] = await page.evaluate(() => ({
      times: window.startupTimes, longTasks: window.longTasks,
      resources: performance.getEntriesByType("resource").map(r => ({
        file: r.name.split("/").pop(), start: Math.round(r.startTime), ms: Math.round(r.duration),
        decoded: r.decodedBodySize, worker: !!r.workerStart,
      })),
    }));
    if (server) result[step].transfers = transfers.splice(0);
    console.log(step, JSON.stringify(result[step].times), "longest task", Math.max(0, ...result[step].longTasks.map(t => t[1])));
    await writeFile(output + ".json", JSON.stringify(result, null, 2));
  }
  async function home() {
    await page.goto(url, { waitUntil: "commit" });
    await page.waitForFunction(() => window.startupTimes?.menu && window.startupTimes.art);
  }
  const button = name => page.getByRole("button", { name, exact: true });
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.start");
  await home();
  await snapshot("cold");
  if (mode === "--menu-only") {
    // Let pending cache writes finish without queuing any race GPU work.
    await page.waitForLoadState("networkidle");
    await home();
    await snapshot("warm");
  } else {
    for (const label of ["Начать смену", "Пропустить сцену", "На старт"]) await button(label).click();
    await page.waitForFunction(() => window.startupTimes.frame);
    await snapshot("race");
  }
  const { profile } = await cdp.send("Profiler.stop");
  await writeFile(output + ".cpuprofile", JSON.stringify(profile));
  if (errors.length) throw Error(errors.join("\n"));
} finally {
  await browser.close();
  server?.close();
}
