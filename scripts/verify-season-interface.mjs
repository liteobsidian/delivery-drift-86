/** Run against a served non-fixture VITE_GAME_RELEASE=season build. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright";

const origin = process.argv[2] ?? "http://127.0.0.1:3044";
const shots = process.env.SEASON_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  if (process.env.SEASON_BROWSER && name !== process.env.SEASON_BROWSER) continue;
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
    await scene.getByText("Саня", { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector(".shift-scene")?.getAttribute("aria-busy") !== "true");
    const initialFigure = await scene.locator(".shift-scene-figure").getAttribute("src");
    if (shots) {
      await scene.locator(".shift-scene-figure").evaluate(node => node.decode());
      await page.screenshot({ path: `${shots}/${name}-opening.png` });
    }
    await page.touchscreen.tap(26, 160);
    assert.equal(await scene.locator(".shift-speaker").innerText(), "Саня");
    await page.mouse.click(540, 140);
    await scene.getByText("Лёха", { exact: true }).waitFor();
    await page.touchscreen.tap(26, 160);
    await scene.getByText("Саня", { exact: true }).waitFor();
    await page.keyboard.press("ArrowRight");
    await scene.getByText("Лёха", { exact: true }).waitFor();
    await scene.getByText("Саня протягивает Лёхе стяжной ремень.", { exact: true }).waitFor();
    const still = scene.locator(".shift-gesture");
    assert.notEqual(await still.getAttribute("src"), initialFigure);
    assert.equal(await still.evaluate(node => getComputedStyle(node).animationName), "none");
    assert.doesNotMatch(await still.getAttribute("src"), /motion/);
    if (shots) await page.screenshot({ path: `${shots}/${name}-gesture.png` });

    await page.waitForFunction(() => document.querySelector(".shift-scene")?.getAttribute("aria-busy") !== "true");
    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await scene.getByText("Лёха", { exact: true }).waitFor();

    const storyImages = /\/src\/assets\/story\/|\/assets\/(?:strap|flag|phone|signature|tire|schedule|lyokha|sanya|krasnodar)-.*\.webp/;
    await page.route(storyImages, route => route.request().resourceType() === "image" ? route.abort() : route.continue());
    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await scene.getByText("Лёха", { exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll(".shift-scene img")].every(node => node.hidden || !node.getAttribute("src")));
    await page.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
    await page.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
    await page.unroute(storyImages);
    if (shots) await page.screenshot({ path: `${shots}/${name}-brief.png` });

    await page.getByRole("button", { name: "На старт", exact: true }).click();
    await page.locator(".hud[data-season]").waitFor();
    await page.locator(".race-countdown").waitFor({ state: "hidden" });
    const gas = page.locator("#tc-gas");
    const brake = page.locator("#tc-brake");
    const speed = () => page.locator(".hud-speed").evaluate(node => Number.parseInt(node.textContent, 10));
    const atSpeed = minimum => page.waitForFunction(value =>
      Number.parseInt(document.querySelector(".hud-speed")?.textContent, 10) >= value, minimum);
    const stopped = () => page.waitForFunction(() =>
      Number.parseInt(document.querySelector(".hud-speed")?.textContent, 10) === 0);
    const touchSession = name === "chromium" ? await page.context().newCDPSession(page) : null;
    const touchPedal = async (pedal, down) => {
      if (!touchSession) {
        await pedal.dispatchEvent(down ? "pointerdown" : "pointerup", {
          pointerId: 2, pointerType: "touch", bubbles: true, cancelable: true,
        });
        return;
      }
      const box = await pedal.boundingBox();
      await touchSession.send("Input.dispatchTouchEvent", {
        type: down ? "touchStart" : "touchEnd",
        touchPoints: down ? [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] : [],
      });
    };
    await gas.waitFor();
    assert.equal(await brake.textContent(), "Назад");
    assert.equal(await page.locator("#tc-reverse").count(), 0);
    await page.waitForTimeout(500);
    assert.equal(await speed(), 0);

    await touchPedal(gas, true);
    await atSpeed(16);
    assert.equal(await brake.textContent(), "Тормоз");
    await touchPedal(gas, false);
    await page.waitForTimeout(250);
    assert.ok(await speed() > 0, "The car should coast when the gas is released");
    await touchPedal(brake, true);
    await stopped();
    await page.waitForTimeout(300);
    assert.equal(await speed(), 0, "Holding the same pedal through a stop should keep braking");
    assert.equal(await brake.textContent(), "Назад");
    await touchPedal(brake, false);
    await touchPedal(brake, true);
    await atSpeed(5);
    await touchPedal(brake, false);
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
      if (!document.querySelector("#tc-gas").classList.contains("on")) throw new Error("independent gas pointer was cleared");
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    const pause = page.getByRole("heading", { name: "Пауза", exact: true });
    await pause.waitFor();
    assert.equal(await page.locator("#touch-controls .on").count(), 0);
    assert.equal(await page.locator("#tc-wheel-knob").evaluate(node => node.style.transform), "translate(0px, 0px)");
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
    await page.getByLabel("Педали слева").check();
    await page.getByText("Настройки сохранены.").waitFor();
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await page.getByRole("button", { name: "Продолжить", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.locator(".hud[data-season]").waitFor();
    const mirror = await gas.boundingBox();
    const wheel = await page.locator("#tc-wheel").boundingBox();
    assert.ok(mirror.x < wheel.x, "Mirrored controls should move the gas to the left of the wheel");
    await touchPedal(gas, true);
    await atSpeed(10);
    await touchPedal(gas, false);
    await page.keyboard.down("s");
    await stopped();
    await page.keyboard.up("s");
    await page.keyboard.down("w");
    await atSpeed(10);
    await page.keyboard.up("w");
    await page.keyboard.press("Escape");
    await pause.waitFor();
    if (shots) await page.screenshot({ path: `${shots}/${name}-pause.png` });
    await page.getByRole("button", { name: "Отменить заезд", exact: true }).click();

    await page.getByRole("button", { name: /^Телефон/ }).click();
    await page.getByRole("button", { name: "Сцены", exact: true }).click();
    await page.getByText(/Пропущена/).waitFor();
    const rotate = page.getByRole("dialog", { name: "Поверните телефон" });
    await page.setViewportSize({ width: 375, height: 667 });
    await rotate.waitFor();
    await page.locator("#turn-phone:modal").waitFor();
    assert.equal(await page.getByRole("button", { name: "Открыть сцену", exact: true }).isVisible(), false);
    await page.keyboard.press("Escape");
    assert.equal(await rotate.isVisible(), true);
    if (shots) await page.screenshot({ path: `${shots}/${name}-portrait-gate.png` });
    await page.setViewportSize({ width: 667, height: 375 });
    await rotate.waitFor({ state: "hidden" });
    await page.locator("#turn-phone:modal").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Открыть сцену", exact: true }).click();
    await scene.getByText("Саня", { exact: true }).waitFor();
    await page.touchscreen.tap(600, 160);
    await scene.getByText("Лёха", { exact: true }).waitFor();
    await page.keyboard.press("ArrowLeft");
    await scene.getByText("Саня", { exact: true }).waitFor();
    await page.touchscreen.tap(600, 160);
    await scene.getByText("Лёха", { exact: true }).waitFor();
    await page.keyboard.press("ArrowRight");
    await scene.getByRole("button", { name: "Продолжить", exact: true }).waitFor();
    if (shots) {
      await scene.locator(".shift-scene-figure").evaluate(node => node.decode());
      await page.screenshot({ path: `${shots}/${name}-journal-scene.png` });
    }
    await page.getByRole("button", { name: "К журналу", exact: true }).click();
    await page.getByRole("heading", { name: "Телефон", exact: true }).waitFor();
    assert.equal(await page.locator("#turn-phone").isVisible(), false);
    await page.getByRole("button", { name: "Квитанции", exact: true }).click();
    await page.getByText("Сохранённых квитанций пока нет.").waitFor();
    assert.deepEqual(errors, []);
    if (shots) await page.screenshot({ path: `${shots}/${name}-phone.png` });
    console.log(`${name}: narrow landscape keyboard, saved scene after reload, missing artwork and audio, manual gas and contextual brake on touch and keyboard, mirrored pedals, blur/pause, journal retained beneath the portrait gate.`);
  } finally {
    await browser.close();
  }
}
