/** Run against a served non-fixture VITE_GAME_RELEASE=season build. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright";

const origin = process.argv[2] ?? "http://127.0.0.1:3044";
const shots = process.env.SEASON_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch(name === "chromium" ? {
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 667, height: 375 }, hasTouch: true, serviceWorkers: "block", reducedMotion: "reduce" });
    page.setDefaultTimeout(45000);
    const errors = [];
    await page.addInitScript(() => {
      Object.defineProperty(window, "AudioContext", { configurable: true, value: class {
        constructor() { throw new Error("Audio unavailable during verification"); }
      } });
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin);
    const start = page.getByRole("button", { name: "Начать смену", exact: true });
    await start.waitFor();
    const scene = page.locator(".shift-scene");
    await page.waitForFunction(() => document.activeElement?.textContent === "Начать смену");
    if (shots) await page.screenshot({ path: `${shots}/${name}-home.png` });

    await page.keyboard.press("Enter");
    await scene.getByText("Тимур", { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector(".shift-scene")?.getAttribute("aria-busy") !== "true");
    await page.keyboard.press("Enter");
    await scene.getByText("Илья", { exact: true }).waitFor();
    await scene.getByText("Тимур протягивает Илье стяжной ремень.", { exact: true }).waitFor();
    const still = scene.locator(".shift-gesture");
    assert.equal(await still.evaluate(node => getComputedStyle(node).animationName), "none");
    assert.doesNotMatch(await still.getAttribute("src"), /motion/);
    if (shots) await page.screenshot({ path: `${shots}/${name}-gesture.png` });

    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await scene.getByText("Илья", { exact: true }).waitFor();

    await page.route(/\/src\/assets\/story\/|\/assets\/(?:strap|flag|phone|signature|tire|schedule|ilya|timur|krasnodar)-.*\.webp/, route => route.request().resourceType() === "image" ? route.abort() : route.continue());
    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await scene.getByText("Илья", { exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll(".shift-scene img")].every(node => node.hidden || !node.getAttribute("src")));
    await page.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
    await page.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
    if (shots) await page.screenshot({ path: `${shots}/${name}-brief.png` });

    await page.getByRole("button", { name: "На старт", exact: true }).click();
    await page.locator(".hud[data-season]").waitFor();
    await page.locator(".race-countdown").waitFor({ state: "hidden" });
    await page.locator("#tc-gas").waitFor({ state: "visible" });
    await page.evaluate(() => {
      const touch = (target, type, pointerId, clientX) => document.querySelector(target).dispatchEvent(new PointerEvent(type, {
        pointerId, pointerType: "touch", clientX, bubbles: true, cancelable: true,
      }));
      touch("#tc-wheel", "pointerdown", 10, 40);
      touch("#tc-wheel", "pointermove", 10, 90);
      touch("#tc-gas", "pointerdown", 20, 630);
      touch("#tc-brake", "pointerdown", 30, 550);
      touch("#tc-hb", "pointerdown", 40, 470);
      if (document.querySelectorAll("#touch-controls .on").length !== 3) throw new Error("pedals must hold independently");
      if (document.querySelector("#tc-wheel-knob").style.transform.includes("(0px,")) throw new Error("steering did not respond");
      touch("#tc-brake", "pointercancel", 30, 550);
      touch("#tc-hb", "lostpointercapture", 40, 470);
      if (!document.querySelector("#tc-gas").classList.contains("on")) throw new Error("independent gas was cleared");
      window.dispatchEvent(new Event("blur"));
    });
    const pause = page.getByRole("heading", { name: "Пауза", exact: true });
    await pause.waitFor();
    assert.equal(await page.locator("#touch-controls .on").count(), 0);
    assert.equal(await page.locator("#tc-wheel-knob").evaluate(node => node.style.transform), "translate(0px, 0px)");
    await page.getByRole("button", { name: "Продолжить", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.locator(".hud[data-season]").waitFor();
    await page.keyboard.press("Escape");
    await pause.waitFor();
    if (shots) await page.screenshot({ path: `${shots}/${name}-pause.png` });
    await page.getByRole("button", { name: "Отменить заезд", exact: true }).click();

    await page.getByRole("button", { name: /^Телефон/ }).click();
    await page.getByRole("button", { name: "Сцены", exact: true }).click();
    await page.getByText(/Пропущена/).waitFor();
    await page.getByRole("button", { name: "Открыть сцену", exact: true }).click();
    await scene.getByText("Тимур", { exact: true }).waitFor();
    await page.getByRole("button", { name: "К журналу", exact: true }).click();
    await page.getByRole("heading", { name: "Телефон", exact: true }).waitFor();
    await page.setViewportSize({ width: 375, height: 667 });
    await page.getByRole("heading", { name: "Телефон", exact: true }).waitFor();
    assert.equal(await page.locator("#turn-phone").isVisible(), false);
    await page.getByRole("button", { name: "Квитанции", exact: true }).click();
    await page.getByText("Сохранённых квитанций пока нет.").waitFor();
    assert.deepEqual(errors, []);
    if (shots) await page.screenshot({ path: `${shots}/${name}-phone.png` });
    console.log(`${name}: narrow landscape keyboard, saved scene after reload, missing artwork and audio, four touch pointers, blur/pause, journal and portrait phone.`);
  } finally {
    await browser.close();
  }
}
