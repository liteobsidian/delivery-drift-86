/** Pass a served build produced with VITE_GAME_RELEASE=season and VITE_SEASON_FIXTURE=0. */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.argv[2] ?? "http://127.0.0.1:3036";
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const options = { viewport: { width: 1100, height: 650 }, reducedMotion: "reduce" };

async function saved(page) {
  return page.evaluate(async () => {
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
    } finally {
      db.close();
    }
  });
}

async function seedK01Losses(page, ids) {
  // Repository tests create these through commitResult. Here a historical save keeps the UI check fast.
  const { profile, attempts } = await saved(page);
  const old = attempts.find(row => row.plan.missionId === "K01");
  await page.evaluate(({ profileId, old, ids }) => new Promise((resolve, reject) => {
    const open = indexedDB.open("delivery-drift-profile");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("attempts", "readwrite");
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
      for (const attemptId of ids) tx.objectStore("attempts").put({
        ...old, attemptId, state: "committed", result: { status: "failed" },
      }, [profileId, attemptId]);
    };
  }), { profileId: profile.profileId, old, ids });
}

async function resumeK01Brief(page) {
  await page.reload();
  await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
  await page.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
}

async function startShift(page, carId) {
  page.setDefaultTimeout(45000);
  await page.goto(origin);
  await page.getByText("Краснодар · Карьера", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Начать смену", exact: true }).click();
  await page.getByRole("button", { name: "Пропустить сцену", exact: true }).click();
  await page.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
  await page.getByText("K01 · Работа", { exact: true }).waitFor();
  await page.getByRole("button", { name: "На старт", exact: true }).click();
  await page.locator(".hud[data-season]").waitFor();
  const { profile, attempts } = await saved(page);
  assert.equal(profile.career.invitationId, "K01");
  assert.deepEqual(profile.career.completedMissionIds, []);
  assert.equal(profile.garage.selectedCarId, carId);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].state, "active");
  const { plan } = attempts[0];
  assert.equal(plan.missionId, "K01");
  assert.equal(plan.mapId, "krasnodar");
  assert.equal(plan.trafficSeed, 861001);
  assert.equal(plan.timeOfDay, "day");
  assert.equal(plan.vehicle.carId, carId);
  return profile;
}

try {
  const clean = await browser.newContext(options);
  const primary = await clean.newPage();
  const errors = [];
  primary.on("pageerror", error => errors.push(error.message));
  const starter = await startShift(primary, "vaz2107turbo");
  assert.equal(starter.garage.ownedById.vaz2107turbo.variant, "stock");
  await primary.locator(".race-countdown").waitFor({ state: "hidden" });
  await primary.keyboard.down("ArrowUp");
  await primary.waitForFunction(() => Number.parseInt(document.querySelector(".hud-speed")?.textContent ?? "", 10) > 10);
  await primary.keyboard.up("ArrowUp");
  await primary.keyboard.press("Escape");
  await primary.getByRole("button", { name: "Отменить заезд", exact: true }).click();
  await primary.getByText("Краснодар · Карьера", { exact: true }).waitFor();
  assert.equal((await saved(primary)).attempts[0].state, "abandoned");
  assert.deepEqual(errors, []);

  const waiting = await clean.newPage();
  await waiting.goto(origin);
  await waiting.getByRole("heading", { name: "Игра открыта в другой вкладке" }).waitFor();
  await waiting.getByRole("button", { name: "Ждать освобождения" }).click();
  await primary.close();
  await waiting.getByText("Краснодар · Карьера", { exact: true }).waitFor();
  await waiting.getByRole("button", { name: "Продолжить смену", exact: true }).click();
  await waiting.getByRole("heading", { name: "До открытия", exact: true }).waitFor();
  assert.equal((await saved(waiting)).profile.profileId, starter.profileId);
  await seedK01Losses(waiting, ["ui-failure-one", "ui-failure-two"]);
  await resumeK01Brief(waiting);
  const assistance = waiting.getByRole("checkbox", { name: "Показывать маршрут до следующей цели на мини-карте", exact: true });
  assert.equal(await assistance.isVisible(), false);
  await seedK01Losses(waiting, ["ui-failure-three"]);
  await resumeK01Brief(waiting);
  await assistance.waitFor();
  assert.equal(await assistance.isChecked(), false);
  await assistance.check();
  await waiting.getByRole("button", { name: "На старт", exact: true }).click();
  await waiting.locator(".hud[data-season]").waitFor();
  const assistedAttempt = (await saved(waiting)).attempts.find(row => row.state === "active");
  assert.equal(assistedAttempt.plan.assistance, "navigation");
  await resumeK01Brief(waiting);
  await waiting.getByRole("button", { name: "На старт", exact: true }).click();
  await waiting.locator(".hud[data-season]").waitFor();
  const recoveredAttempt = (await saved(waiting)).attempts.find(row => row.state === "active");
  assert.notEqual(recoveredAttempt.attemptId, assistedAttempt.attemptId);
  assert.deepEqual(recoveredAttempt.plan, assistedAttempt.plan);
  await clean.close();

  const imported = await browser.newContext(options);
  const legacy = await imported.newPage();
  await legacy.addInitScript(() => {
    localStorage.setItem("delivery-drift-86-save-v2", JSON.stringify({
      money: 76074, economyVersion: 1, carId: "ae86", ownedCars: ["ae86"], mapId: "tokyo",
    }));
  });
  const migrated = await startShift(legacy, "ae86");
  assert.equal(migrated.legacy.mapId, "tokyo");
  assert.equal(migrated.wallet.legacyRub, 76074);
  await imported.close();
  console.log("The production season opened K01 in Krasnodar with clean and migrated profiles, and resumed after Web Lock handover.");
} finally {
  await browser.close();
}
