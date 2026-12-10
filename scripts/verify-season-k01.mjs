/** Physical route and IndexedDB smoke. Serve DEV or mode=verification with VITE_GAME_RELEASE=season and fixture disabled. */
import assert from "node:assert/strict";
import { driveBakery } from "./drive-bakery.mjs";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { graphicsArgs } from "./verification-graphics.mjs";

const origin = process.argv[2];
const touchMode = process.argv.includes("--touch-yard");
if (!origin) throw new Error("Pass the URL of a non-fixture Season development server.");
const shots = process.env.SEASON_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ args: graphicsArgs });
try {
  const page = await browser.newPage({ viewport: { width: 830, height: 465 }, reducedMotion: "reduce", hasTouch: touchMode });
  page.setDefaultTimeout(45000);
  const virtualClock = process.argv.includes("--virtual-clock");
  if (virtualClock) await page.clock.install();
  if (process.argv.includes("--no-raster")) await page.addInitScript(() => {
    for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
      WebGL2RenderingContext.prototype[method] = () => {};
    }
  });
  if (touchMode) await page.addInitScript(() => {
    localStorage.setItem("delivery-drift-86-save-v2", JSON.stringify({
      money: 12000, economyVersion: 1, deliveries: 17, carId: "vaz2107turbo", ownedCars: ["vaz2107turbo"],
    }));
  });
  await page.goto(origin);
  const control = label => page.getByRole("button", { name: label, exact: true });
  await control("Начать смену").click();
  await control("Пропустить сцену").click();
  await control("На старт").click();
  await page.locator(".hud[data-season]").waitFor();
  await driveBakery(page, touchMode);

  console.log(`Starting K01 through ${touchMode ? "touch" : "keyboard"}`);
  const result = page.locator("[data-season-receipt]");
  if (virtualClock) {
    const deadline = Date.now() + 240_000;
    while (!(await result.isVisible()) && Date.now() < deadline) await page.clock.runFor(500);
  }
  await result.waitFor({ timeout: 240_000 }).catch(async error => {
    console.error(await page.evaluate(() => window.trace?.slice(-5)));
    throw error;
  });
  assert.equal(await result.locator("h2").textContent(), "Заказ принят");
  const readSave = () => page.evaluate(async () => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open("delivery-drift-profile"));
    try {
      const tx = db.transaction(["profiles", "attempts"], "readonly");
      const [profile, attempts] = await Promise.all([
        read(tx.objectStore("profiles").get("local")),
        read(tx.objectStore("attempts").getAll()),
      ]);
      return { profile, attempts };
    } finally { db.close(); }
  });
  const saved = await readSave();
  const entry = saved.attempts.find(attempt => attempt.plan.missionId === "K01");
  assert.equal(entry.state, "committed");
  assert.equal(entry.result.status, "completed");
  assert.deepEqual(saved.profile.career.completedMissionIds, ["K01"]);
  const startingWallet = touchMode ? 12000 : 8000;
  if (touchMode) assert.equal(saved.profile.legacy.deliveries, 17);
  assert.equal(saved.profile.wallet.earnedRub + saved.profile.wallet.legacyRub, startingWallet + entry.receipt.walletDelta);
  assert(entry.result.elapsedTicks > 600);
  const gates = await page.evaluate(() => window.trace?.map(sample => sample.gates).flat());
  assert(gates.includes(touchMode ? "k-yard-exit" : "k-avenue-exit"));
  assert.equal(entry.receipt.balanceAfter, saved.profile.wallet.earnedRub + saved.profile.wallet.legacyRub);
  const checkText = await result.locator("[data-season-total]").textContent();
  if (shots) await page.screenshot({ path: `${shots}/k01-${touchMode ? "touch-yard" : "keyboard-avenue"}-live-receipt.png` });
  console.log(`K01 browser ${touchMode ? "touch / migrated / yard" : "keyboard / clean / avenue"}, ${(entry.result.elapsedTicks / 60).toFixed(1)} s. ${checkText}`);
  await control("Работа").click();
  await control("Выбрать предложение").first().waitFor();
  await control("К смене").click();
  await control("Гараж").click();
  await page.getByText("ГАРАЖ", { exact: true }).waitFor();
  await page.locator('[data-a="part:tires"]').click();
  await page.locator('[data-a="up:tires"]').click();
  await page.locator(".pit-detail").getByText(/УРОВЕНЬ 1 ИЗ/).waitFor();
  const { wallet } = (await readSave()).profile;
  assert.equal(wallet.earnedRub + wallet.legacyRub, entry.receipt.balanceAfter - 4000);
  await page.getByRole("button", { name: "Назад в меню", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: /^Телефон/ }).click();
  await control("Квитанции").click();
  await control("Открыть квитанцию").click();
  assert.equal(await result.locator("[data-season-total]").textContent(), checkText);
  if (shots) await page.screenshot({ path: `${shots}/k01-${touchMode ? "touch-yard" : "keyboard-avenue"}-archived-receipt.png` });
  await control("К квитанциям").click();
  await control("Открыть квитанцию").waitFor();
  console.log("Work and garage opened after K01. After a tuning purchase and reload, the archived receipt preserved the original balance.");
} finally {
  await browser.close();
}
