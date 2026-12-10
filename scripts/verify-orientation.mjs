/** Run against a served season build. Pass a staging slot URL to cover its native profile editor. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { graphicsArgs } from "./verification-graphics.mjs";

const origin = process.argv[2] ?? "http://127.0.0.1:5187/";
const staging = /^\/stg\/v-[0-9a-f]{24}\//.test(new URL(origin).pathname);
const shots = process.env.SEASON_SCREENSHOTS;
const options = Object.fromEntries(process.argv.slice(3).map(arg => [arg, true]));
const portrait = { width: 375, height: 667 };
const landscape = { width: 667, height: 375 };
if (shots) await mkdir(shots, { recursive: true });

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  if ((options["--chromium"] || options["--webkit"]) && !options[`--${name}`]) continue;
  const browser = await engine.launch(name === "chromium" ? { args: graphicsArgs } : {});
  try {
    const page = await browser.newPage({ viewport: portrait, hasTouch: true, serviceWorkers: "block", reducedMotion: "reduce" });
    page.setDefaultTimeout(45000);
    const button = name => page.getByRole("button", { name, exact: true });
    const heading = name => page.getByRole("heading", { name, exact: true });
    const gate = page.getByRole("dialog", { name: "Поверните телефон", exact: true });
    const start = button("Начать смену");
    const rotate = async viewport => {
      await page.setViewportSize(viewport);
      await gate.waitFor({ state: viewport === portrait ? "visible" : "hidden" });
      await page.locator("#turn-phone:modal").waitFor({ state: viewport === portrait ? "visible" : "detached" });
    };
    const mutedSwitch = page.getByRole("switch", { name: /^Звук/ });
    await page.goto(origin, { waitUntil: "commit" });
    await gate.waitFor();
    assert.equal(await page.locator("#startup-loading").isVisible(), false);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.touchscreen.tap(188, 300);
    assert.equal(await start.isVisible(), false);
    await page.locator("#turn-phone:modal").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await gate.isVisible(), true);
    if (shots) await page.screenshot({ path: `${shots}/${name}-gate.png` });

    await rotate(landscape);
    await start.waitFor();
    assert.equal(await page.title(), "Delivery Drift");
    await button("Настройки").click();
    await heading("Настройки").waitFor();
    const sound = await mutedSwitch.getAttribute("aria-checked");
    await rotate(portrait);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.touchscreen.tap(188, 300);
    assert.equal(await heading("Настройки").isVisible(), false);
    await rotate(landscape);
    await heading("Настройки").waitFor();
    assert.equal(await mutedSwitch.getAttribute("aria-checked"), sound);

    if (staging) {
      await button("Админ-панель").click();
      const admin = page.getByRole("dialog", { name: "Управление тестовым профилем", exact: true });
      const balance = admin.getByLabel("Баланс, ₽", { exact: true });
      await balance.fill("12345");
      await rotate(portrait);
      assert.equal(await admin.isVisible(), false);
      assert.equal(await page.locator("dialog.staging-profile-tools[open]").count(), 1);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      assert.equal(await gate.isVisible(), true);
      assert.equal(await page.locator("dialog.staging-profile-tools[open]").count(), 1);
      await rotate(landscape);
      await admin.waitFor();
      assert.equal(await balance.inputValue(), "12345");
      await page.keyboard.press("Escape");
      await admin.waitFor({ state: "hidden" });
      assert.equal(await button("Админ-панель").evaluate(node => node === document.activeElement), true);
    }
    await button("Назад").click();

    await start.click();
    const scene = page.locator(".shift-scene");
    await scene.waitFor();
    const currentScript = await scene.locator(".shift-script").innerText();
    await rotate(portrait);
    assert.equal(await scene.isVisible(), false);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.touchscreen.tap(188, 300);
    await rotate(landscape);
    await scene.waitFor();
    assert.equal(await scene.locator(".shift-script").innerText(), currentScript);
    await button("Пропустить сцену").click();
    await button("На старт").click();

    const hud = page.locator(".hud[data-season]");
    const timer = hud.locator(".hud-timer");
    await hud.waitFor();
    await page.locator(".race-countdown").waitFor({ state: "hidden" });
    const brake = page.locator("#tc-brake");
    await brake.dispatchEvent("pointerdown", { pointerId: 31, pointerType: "touch", cancelable: true });
    assert.equal(await page.locator("#tc-brake.on").count(), 1);
    await page.keyboard.down("ArrowLeft");
    await rotate(portrait);
    const frozenTimer = await timer.textContent();
    await page.waitForTimeout(1200);
    assert.equal(await timer.textContent(), frozenTimer);
    assert.equal(await hud.isVisible(), false);
    assert.equal(await page.locator("#touch-controls .on").count(), 0);
    await page.keyboard.up("ArrowLeft");
    await page.keyboard.press("Escape");
    await rotate(landscape);
    await heading("Пауза").waitFor();
    assert.equal(await hud.isVisible(), false);
    await button("Продолжить").click();
    await hud.waitFor();
    await page.waitForFunction(value => document.querySelector(".hud-timer")?.textContent !== value, frozenTimer);
    assert.equal(await page.locator("#touch-controls .on").count(), 0);
    await page.keyboard.press("Escape");
    await button("Отменить заезд").click();

    await page.getByRole("button", { name: /^Телефон/ }).click();
    await button("Сцены").click();
    await rotate(portrait);
    assert.equal(await button("Открыть сцену").isVisible(), false);
    await rotate(landscape);
    await button("Открыть сцену").waitFor();

    const desktop = await browser.newPage({ viewport: portrait, serviceWorkers: "block" });
    try {
      await desktop.goto(origin, { waitUntil: "commit" });
      await desktop.getByRole("dialog", { name: "Поверните телефон", exact: true }).waitFor();
      assert.equal(await desktop.getByRole("button", { name: "Начать смену", exact: true }).isVisible(), false);
    } finally { await desktop.close(); }
    console.log(`${name}: cold-start portrait, desktop narrow portrait, settings${staging ? ", native staging editor" : ""}, scene, frozen race and explicit resume, journal.`);
  } finally { await browser.close(); }
}
