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
    const figure = scene.locator(".shift-scene-figure");
    const initialFigure = await figure.getAttribute("src");
    assert.deepEqual(await figure.evaluate(node => {
      const style = getComputedStyle(node);
      return { mask: style.maskImage, opacity: style.opacity };
    }), { mask: "none", opacity: "1" });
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
    const still = scene.locator(".shift-scene-cutaway img");
    await still.evaluate(node => node.decode());
    assert.notEqual(await figure.getAttribute("src"), initialFigure);
    assert.notEqual(await still.getAttribute("src"), await figure.getAttribute("src"));
    const backdrop = scene.locator(".shift-scene-backdrop");
    assert.ok(await backdrop.evaluate(async node => { await node.decode(); return node.naturalWidth >= 1000; }));
    await page.setViewportSize({ width: 568, height: 256 });
    assert.ok(await scene.evaluate(node => {
      const cutaway = node.querySelector(".shift-scene-cutaway img").getBoundingClientRect();
      const subtitle = node.querySelector(".shift-subtitle").getBoundingClientRect();
      return node.scrollHeight === node.clientHeight && node.scrollWidth === node.clientWidth
        && cutaway.height > 0 && cutaway.bottom <= subtitle.top && subtitle.bottom <= innerHeight;
    }), "Dialogue and the cutaway must fit a short landscape screen");
    await page.setViewportSize({ width: 667, height: 375 });
    assert.equal(await still.evaluate(node => getComputedStyle(node).animationName), "none");
    assert.doesNotMatch(await still.getAttribute("src"), /motion/);
    if (shots) await page.screenshot({ path: `${shots}/${name}-gesture.png` });

    await page.waitForFunction(() => document.querySelector(".shift-scene")?.getAttribute("aria-busy") !== "true");
    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await scene.getByText("Лёха", { exact: true }).waitFor();

    const failedGesture = /\/strap-motion(?:-[^/]+)?\.webp/;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const motionRequest = page.waitForRequest(request => request.resourceType() === "image" && failedGesture.test(request.url()));
    const abortImage = route => route.request().resourceType() === "image" ? route.abort() : route.continue();
    await page.route(failedGesture, abortImage);
    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await motionRequest;
    await page.waitForFunction(() => {
      const image = document.querySelector(".shift-scene-cutaway img");
      return /\/strap(?:-[^/]+)?\.webp/.test(image?.src) && !image.src.includes("strap-motion") && image.naturalWidth > 0;
    });
    await page.unroute(failedGesture);
    await page.emulateMedia({ reducedMotion: "reduce" });

    const failedExpression = /\/lyokha-focused(?:-[^/]+)?\.webp/;
    await page.route(failedExpression, abortImage);
    await page.reload();
    await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
    await page.waitForFunction(() => {
      const image = document.querySelector(".shift-scene-figure");
      return /lyokha-neutral/.test(image?.src) && image.naturalWidth > 0;
    });
    await page.unroute(failedExpression);

    const storyImages = /\/src\/assets\/story\/|\/assets\/(?:strap|flag|phone|signature|tire|schedule|lyokha|sanya|krasnodar|career-krasnodar)-.*\.webp|\/src\/assets\/ui\/career-krasnodar\.webp/;
    await page.route(storyImages, abortImage);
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
    const stick = page.locator("#tc-wheel");
    const speed = () => page.locator(".hud-speed").evaluate(node => Number.parseInt(node.textContent, 10));
    const atSpeed = minimum => page.waitForFunction(value =>
      Number.parseInt(document.querySelector(".hud-speed")?.textContent, 10) >= value, minimum);
    const stopped = () => page.waitForFunction(() =>
      Number.parseInt(document.querySelector(".hud-speed")?.textContent, 10) === 0);
    const touchSession = name === "chromium" ? await page.context().newCDPSession(page) : null;
    const touchStick = async (direction, dx = 0) => {
      const box = await stick.boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const event = async (type, x, y) => {
        if (touchSession) await touchSession.send("Input.dispatchTouchEvent", {
          type: { pointerdown: "touchStart", pointerup: "touchEnd", pointermove: "touchMove" }[type],
          touchPoints: type === "pointerup" ? [] : [{ x, y }],
        });
        else await stick.dispatchEvent(type, { pointerId: 2, pointerType: "touch", clientX: x, clientY: y, bubbles: true, cancelable: true });
      };
      if (!direction) return event("pointerup", x, y);
      await event("pointerdown", x, y);
      await event("pointermove", x + dx, y + direction * 52);
    };
    await stick.waitFor();
    assert.equal(await page.locator("#tc-gas, #tc-reverse").count(), 0);
    await page.waitForTimeout(500);
    assert.equal(await speed(), 0);
    await touchStick(-1);
    await atSpeed(16);
    await touchStick(0);
    await page.waitForTimeout(250);
    assert.ok(await speed() > 0, "The car should coast when the joystick is released");
    const mapPose = () => page.locator("#minimap").evaluate(canvas => {
      const { width, height } = canvas;
      const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
      let total = 0, x = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 235 || pixels[i + 1] < 246 || pixels[i + 2] < 248) continue;
        total++;
        x += (i / 4) % width;
      }
      return x / total;
    });
    await touchStick(1);
    await page.waitForFunction(() => Number.parseInt(document.querySelector(".hud-speed")?.textContent, 10) <= 2);
    const turnaround = await mapPose();
    await atSpeed(15);
    await page.waitForTimeout(300);
    assert.ok(await mapPose() < turnaround,
      "A single held downward gesture must move the car back toward the start after braking");
    const brake = page.getByLabel("ТОРМОЗ", { exact: true });
    const pedal = (down) => brake.dispatchEvent(down ? "pointerdown" : "pointerup", {
      pointerId: 55, pointerType: "touch", bubbles: true, cancelable: true,
    });
    await pedal(true);
    await stopped();
    await page.waitForTimeout(300);
    assert.equal(await speed(), 0, "The service brake must override held reverse");
    await touchStick(0);
    await pedal(false);
    await pedal(true);
    await page.waitForTimeout(300);
    assert.equal(await speed(), 0, "The service brake must not engage reverse");
    await pedal(false);
    await page.evaluate(() => {
      const touch = (target, type, pointerId, clientX, clientY = 0) => document.querySelector(target).dispatchEvent(new PointerEvent(type, {
        pointerId, pointerType: "touch", clientX, clientY, bubbles: true, cancelable: true,
      }));
      touch("#tc-wheel", "pointerdown", 10, 40);
      touch("#tc-wheel", "pointermove", 10, 90, -40);
      touch("#tc-nitro", "pointerdown", 30, 550);
      touch("#tc-hb", "pointerdown", 40, 470);
      if (document.querySelectorAll("#touch-controls .on").length !== 2) throw new Error("nitro and handbrake must hold independently");
      const knob = document.querySelector("#tc-wheel-knob");
      if (knob.style.transform.includes("(0px,") || knob.style.transform.endsWith(", 0px)")) throw new Error("diagonal motion did not respond");
      touch("#tc-nitro", "pointercancel", 30, 550);
      touch("#tc-hb", "lostpointercapture", 40, 470);
      if (knob.style.transform === "translate(0px, 0px)") throw new Error("joystick was cleared");
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    const pause = page.getByRole("heading", { name: "Пауза", exact: true });
    await pause.waitFor();
    assert.equal(await page.locator("#touch-controls .on").count(), 0);
    assert.equal(await page.locator("#tc-wheel-knob").evaluate(node => node.style.transform), "translate(0px, 0px)");
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
    await page.getByLabel("Кнопки слева").check();
    await page.getByText("Настройки сохранены.").waitFor();
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await page.getByRole("button", { name: "Продолжить", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.locator(".hud[data-season]").waitFor();
    const mirror = await page.locator("#tc-nitro").boundingBox();
    const wheel = await page.locator("#tc-wheel").boundingBox();
    assert.ok(mirror.x < wheel.x, "Mirrored controls should move nitro to the left of the wheel");
    await touchStick(-1);
    await atSpeed(10);
    await touchStick(0);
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
    await scene.getByText(/в RDS/).waitFor();
    await page.keyboard.press("ArrowRight");
    await scene.getByText(/во сколько/).waitFor();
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
    if (shots) await page.screenshot({ path: `${shots}/${name}-phone.png` });

    // Seed an existing archive entry so the artwork check need not replay the earlier races.
    await page.evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open("delivery-drift-profile");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("profiles", "readwrite");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
        const profiles = tx.objectStore("profiles");
        const get = profiles.get("local");
        get.onsuccess = () => {
          const profile = get.result;
          profile.story.eventIds.push("K-C");
          profile.story.choices["state:K-C"] = "seen";
          profiles.put(profile, "local");
        };
      };
    }));
    await page.reload();
    await page.getByRole("button", { name: /^Телефон/ }).click();
    await page.getByRole("button", { name: "Сцены", exact: true }).click();
    await page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Две подписи" }) })
      .getByRole("button", { name: "Открыть сцену", exact: true }).click();
    await scene.getByText("Лёха", { exact: true }).waitFor();
    assert.match(await figure.getAttribute("src"), /lyokha-loading-focused/);
    assert.match(await backdrop.getAttribute("src"), /krasnodar-loading/);
    assert.ok(await backdrop.evaluate(async node => { await node.decode(); return node.naturalWidth >= 1200; }));
    assert.ok(await figure.evaluate(async node => {
      await node.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const context = canvas.getContext("2d");
      context.drawImage(node, 0, 0, 64, 64);
      const alpha = context.getImageData(0, 0, 64, 64).data.filter((_, i) => i % 4 === 3);
      return alpha.some(value => value === 0) && alpha.some(value => value === 255);
    }), "Lyokha's portrait must contain real transparency and opaque pixels");
    if (shots) {
      await page.screenshot({ path: `${shots}/${name}-two-signatures-compact.png` });
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.screenshot({ path: `${shots}/${name}-two-signatures-wide.png` });
    }
    assert.deepEqual(errors, []);
    console.log(`${name}: narrow landscape keyboard, saved scene after reload, missing artwork and audio, two-axis joystick, separate service brake and manual keyboard controls, mirrored pedals, blur/pause, journal retained beneath the portrait gate.`);
  } finally {
    await browser.close();
  }
}
