/** Drive the published first order with normal keyboard events and the pixels of the visible minimap. */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { graphicsArgs } from "./verification-graphics.mjs";

const origin = process.argv[2];
if (!origin) throw new Error("Usage: node scripts/verify-published-order.mjs <production-url> [--fresh-only|--imported-only]");
const target = new URL(origin);
if (!["http:", "https:"].includes(target.protocol)) throw new Error("Pass an HTTP or HTTPS game URL");

const mode = process.argv.includes("--fresh-only") ? [false] : process.argv.includes("--imported-only") ? [true] : [false, true];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const rubles = text => Number(text.replace(/[^\d-]/g, ""));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Calibration of the avenue route against the north-up 150px Krasnodar map.
// All steering feedback below comes from the displayed car triangle and speed.
const path = [
  [-135, -136], [-86, -136], [-29, -136], [-16, -131], [-11, -117], [-11, -12], [-14, 8],
  [-27, 21], [-49, 24], [-79, 24], [-85, 37], [-102, 44], [-137, 44], [-149, 51], [-151, 92],
  [-146, 104], [-133, 111], [-94, 111],
];
const stations = [0];
const lengths = path.slice(1).map(([x, z], i) => {
  const size = Math.hypot(x - path[i][0], z - path[i][1]);
  stations.push(stations[i] + size);
  return size;
});

function sampleHud() {
  const canvas = document.querySelector("#minimap");
  const speed = document.querySelector(".hud-speed");
  if (!(canvas instanceof HTMLCanvasElement) || !speed) return null;
  const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  const car = [];
  let weight = 0, cx = 0, cz = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    // The player arrow is ice white, distinct from the mint and amber route markers.
    if (r < 92 || g < r || b < g || g - r > 20 || b - g > 20) continue;
    const w = Math.min(1, (r - 58) / 182);
    const x = (i / 4) % canvas.width + 0.5, z = Math.floor(i / 4 / canvas.width) + 0.5;
    car.push([x, z, w]);
    weight += w;
    cx += x * w;
    cz += z * w;
  }
  if (weight < 8) return null;
  cx /= weight;
  cz /= weight;
  let xx = 0, zz = 0, xz = 0;
  for (const [x, z, w] of car) {
    xx += w * (x - cx) ** 2;
    zz += w * (z - cz) ** 2;
    xz += w * (x - cx) * (z - cz);
  }
  const theta = Math.atan2(2 * xz, xx - zz) / 2;
  let dx = Math.cos(theta), dz = Math.sin(theta);
  const thirdMoment = car.reduce((sum, [x, z, w]) => sum + w * ((x - cx) * dx + (z - cz) * dz) ** 3, 0);
  if (thirdMoment < 0) { dx = -dx; dz = -dz; }
  const unitsPerPixel = 348.5 / 150;
  return { objective: document.querySelector(".hud-season-objective")?.textContent ?? "",
    x: (cx + dx * (5 / 6) - 75) * unitsPerPixel,
    z: (cz + dz * (5 / 6) - 75) * unitsPerPixel + 0.25,
    heading: Math.atan2(dx, dz), speed: Number.parseInt(speed.textContent, 10) / 5.4 };
}

function guidance(pose, segment) {
  let nearest = { index: segment, station: stations[segment], distance: Infinity };
  for (let i = Math.max(0, segment - 1); i <= Math.min(lengths.length - 1, segment + 2); i++) {
    const [x, z] = path[i], [nx, nz] = path[i + 1], length = lengths[i];
    const t = clamp(((pose.x - x) * (nx - x) + (pose.z - z) * (nz - z)) / (length * length), 0, 1);
    const distance = Math.hypot(pose.x - x - t * (nx - x), pose.z - z - t * (nz - z));
    if (distance < nearest.distance) nearest = { index: i, station: stations[i] + length * t, distance };
  }
  const end = stations.at(-1), remaining = end - nearest.station;
  const s = Math.min(end, nearest.station + 4 + pose.speed * 0.25);
  let i = nearest.index;
  while (i < lengths.length - 1 && stations[i + 1] < s) i++;
  const [x, z] = path[i], [nx, nz] = path[i + 1], t = clamp((s - stations[i]) / lengths[i], 0, 1);
  const aim = Math.atan2(x + (nx - x) * t - pose.x, z + (nz - z) * t - pose.z) - pose.heading;
  const error = Math.atan2(Math.sin(aim), Math.cos(aim));
  const goal = path.at(-1);
  const distance = Math.hypot(pose.x - goal[0], pose.z - goal[1]);
  const near = remaining < 8;
  const targetSpeed = near ? clamp(distance * 0.78, 0, 4.0) : Math.max(5, 12.8 - 15 * Math.abs(error));
  const hold = near && distance < 1.8;
  return { ...nearest, error, distance, remaining, keys: {
    ArrowLeft: !hold && error > 0.09, ArrowRight: !hold && error < -0.09,
    ArrowDown: hold || pose.speed > targetSpeed + 0.35,
    ArrowUp: !hold && pose.speed < targetSpeed,
  } };
}

async function drive(page) {
  const pressed = new Set();
  const hud = page.locator(".hud[data-season]");
  const trace = [];
  let nextTrace = 0, segment = 0, stopPrompt = false, receiving = false, sawManualThrottle = false;
  const deadline = Date.now() + 210000;
  try {
    while (Date.now() < deadline && await hud.isVisible()) {
      const pose = await page.evaluate(sampleHud);
      if (pose) {
        sawManualThrottle ||= pressed.has("ArrowUp") && pose.speed >= 2 && segment === 0;
        stopPrompt ||= /остановись в жёлтой зоне|держи тормоз в жёлтой зоне/iu.test(pose.objective);
        receiving ||= pressed.has("ArrowDown") && /держи тормоз · приёмка/iu.test(pose.objective);
        const decision = guidance(pose, segment);
        segment = decision.index;
        for (const [key, down] of Object.entries(decision.keys)) {
          if (down && !pressed.has(key)) {
            await page.keyboard.down(key);
            pressed.add(key);
          } else if (!down && pressed.has(key)) {
            await page.keyboard.up(key);
            pressed.delete(key);
          }
        }
        if (Date.now() > nextTrace) {
          trace.push({ ...pose, stage: segment, remaining: decision.remaining, distance: decision.distance });
          if (process.env.DD86_PUBLISHED_TRACE === "1") console.log(JSON.stringify(trace.at(-1)));
          nextTrace = Date.now() + 1800;
        }
      }
      await page.waitForTimeout(38);
    }
    assert.ok(!(await hud.isVisible()), "The order did not settle before the drive deadline");
    assert.ok(sawManualThrottle, "The car did not accelerate while ArrowUp was held");
    assert.ok(stopPrompt, "The HUD did not show an actionable stop instruction");
    assert.ok(receiving, "The HUD did not show acceptance while the brake was held");
    try {
      await page.locator(".season-receipt-lines").getByText(/Оплата доставки/).waitFor({ timeout: 10000 });
    } catch (error) {
      const pageText = await page.locator("body").innerText();
      throw new Error(`The order did not pay. Screen: ${pageText.slice(-1000)}`, { cause: error });
    }
  } catch (error) {
    console.error("Visible minimap samples", JSON.stringify(trace.slice(-12)));
    console.error("Current screen", (await page.locator("body").innerText()).slice(-800));
    throw error;
  } finally {
    for (const key of pressed) await page.keyboard.up(key);
  }
}

async function receipt(page) {
  const total = await page.locator("[data-season-total]").textContent();
  const values = total?.match(/Итого\s+([\d\s]+)\s*₽\s*·\s*Баланс\s+([\d\s]+)\s*₽/u);
  assert.ok(values, `Could not read the paid receipt: ${total}`);
  const award = rubles(values[1]), balance = rubles(values[2]);
  assert.ok(award > 0);
  return { award, balance };
}

const browser = await chromium.launch({ args: graphicsArgs });
try {
  for (const imported of mode) {
    const context = await browser.newContext({ viewport: { width: 640, height: 360 }, reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(25000);
      if (imported) {
        await page.addInitScript(() => {
          const slot = /^\/stg\/(v-[0-9a-f]{24})(?:\/|$)/.exec(location.pathname)?.[1];
          const suffix = slot ? `:${slot}` : "";
          const fixtureKey = "published-order-legacy-fixture" + suffix;
          if (localStorage.getItem(fixtureKey)) return;
          localStorage.setItem("delivery-drift-86-save-v2" + suffix, JSON.stringify({
            economyVersion: 1, money: 12000, deliveries: 17, carId: "vaz2107turbo", ownedCars: ["vaz2107turbo"],
          }));
          localStorage.setItem(fixtureKey, "1");
        });
      }
      await page.goto(target.href);
      await button(page, "Начать смену").waitFor();
      if (imported) await page.getByText(/Твой гараж перенесён.*Первая смена/).waitFor();
      await button(page, "Начать смену").click();
      await button(page, "Пропустить сцену").click();
      await page.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
      await button(page, "На старт").click();
      await page.locator(".hud[data-season]").waitFor();
      await page.locator(".race-countdown").waitFor({ state: "hidden" });
      const startingBalance = rubles(await page.locator(".hud-money").textContent());
      assert.equal(startingBalance, imported ? 12000 : 8000);
      const initialPose = await page.evaluate(sampleHud);
      assert.ok(initialPose && Math.hypot(initialPose.x + 135, initialPose.z + 136) < 2.5
        && Math.abs(initialPose.heading - Math.PI / 2) < 0.2, `Minimap calibration: ${JSON.stringify(initialPose)}`);
      await page.waitForTimeout(600);
      const idlePose = await page.evaluate(sampleHud);
      assert.ok(idlePose && idlePose.speed === 0 && Math.hypot(idlePose.x - initialPose.x, idlePose.z - initialPose.z) < 0.2,
        `Car must wait for an explicit gas input: ${JSON.stringify(idlePose)}`);
      console.log(`${imported ? "Imported" : "Fresh"} profile: starting K01 with ${startingBalance} RUB.`);
      await drive(page);
      const first = await receipt(page);
      console.log(`Paid ${first.award} RUB, checking persistence of balance ${first.balance} RUB.`);
      assert.equal(first.balance, startingBalance + first.award);
      await page.reload();
      await page.getByRole("button", { name: /^Телефон/ }).click();
      await button(page, "Квитанции").click();
      const saved = page.locator("article").filter({ has: page.getByRole("heading", { name: "До открытия", exact: true }) });
      await button(saved, "Открыть квитанцию").click();
      assert.deepEqual(await receipt(page), first);
      await button(page, "К квитанциям").click();
      await button(page, "К смене").click();
      await button(page, "Продолжить смену").click();
      await page.getByRole("heading", { name: "Коробка без шума", exact: true }).waitFor();
      await button(page, "На старт").click();
      await page.locator(".hud[data-season]").waitFor();
      await page.waitForFunction(value => Number(document.querySelector(".hud-money")?.textContent?.replace(/[^\d-]/g, "")) === value, first.balance);
      console.log(`${imported ? "Imported" : "Fresh"} profile: K01 paid ${first.award} RUB, balance ${first.balance} RUB in both the reloaded receipt and K02 HUD.`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
