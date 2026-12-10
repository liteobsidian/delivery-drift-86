/** Browser smoke for the two race fixtures. Run against VITE_GAME_RELEASE=season VITE_SEASON_FIXTURE=1. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const origin = process.argv[2] ?? "http://127.0.0.1:5187";
const screenshots = process.argv[3];
if (screenshots) await mkdir(screenshots, { recursive: true });

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 610 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const hud = page.locator(".hud[data-season] .hud-drift");
  const button = action => page.locator(`[data-a="${action}"]`).first();

  await page.goto(origin);
  await button("play").click();
  await button("season-k03").click();
  await button("season-start").click();
  await hud.waitFor();
  await page.keyboard.down("ArrowUp");
  try {
    assert.match(await hud.textContent(), /[12]-е место/);
    if (screenshots) await page.screenshot({ path: join(screenshots, "k03-grid.png") });
    await page.waitForFunction(() => document.querySelector(".hud-drift")?.textContent?.includes("Фальстарт +2 с"));
  } finally {
    await page.keyboard.up("ArrowUp");
  }
  await page.keyboard.press("Escape");
  await button("quit").click();

  await button("season-k05").click();
  await button("season-start").click();
  await hud.waitFor();
  assert.match(await hud.textContent(), /Проезд 1\/2 · Ведущий/);
  if (screenshots) await page.screenshot({ path: join(screenshots, "k05-grid.png") });
  await page.keyboard.press("Escape");
  await button("quit").click();
  await button("season-k05").waitFor();
  assert.deepEqual(errors, []);
  console.log("K03 and K05 launched from the season board. K03 recorded a keyboard false start. K05 displayed the first role.");
} finally {
  await browser.close();
}
