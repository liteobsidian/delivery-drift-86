/** Browser checks for actual practice physics, the failure link, and migrated garage/archive actions. */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const origin = process.argv[2];
if (!origin) throw new Error("Usage: node scripts/verify-timur-school.mjs <verification-url>");
const bundle = await build({ stdin: { contents: `
  export { CAR_CATALOG } from "./src/game/garage/catalog";
  export { openProfileDatabase, inTransaction, request } from "./src/game/profile/database";
  export { inspectLegacy, LEGACY_KEYS, migrateLegacy } from "./src/game/profile/migrations";
`, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" },
  bundle: true, write: false, format: "iife", globalName: "TimurSchoolAcceptance", define: { "import.meta.url": JSON.stringify(origin) } });

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 670, height: 375 }, reducedMotion: "reduce",
    serviceWorkers: "block", hasTouch: true });
  await page.clock.install();
  await page.addInitScript({ content: `${bundle.outputFiles[0].text}\nwindow.TimurSchoolAcceptance = TimurSchoolAcceptance;` });
  await page.addInitScript(() => {
    for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
      WebGL2RenderingContext.prototype[method] = () => {};
    }
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const readProfile = () => page.evaluate(async () => {
    const { openProfileDatabase, inTransaction, request } = window.TimurSchoolAcceptance;
    const db = await openProfileDatabase(indexedDB);
    try {
      return await inTransaction(db, ["profiles"], "readonly", tx => request(tx.objectStore("profiles").get("local")));
    } finally { db.close(); }
  });

  await page.route("**/__school_entry", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>School fixture</title>" }));
  await page.goto(new URL("/__school_entry", origin).href);
  await page.evaluate(async () => {
    const { inspectLegacy, LEGACY_KEYS, migrateLegacy, openProfileDatabase, inTransaction, request } = window.TimurSchoolAcceptance;
    const old = inspectLegacy({ [LEGACY_KEYS.v2]: JSON.stringify({ economyVersion: 1, money: 53000, carId: "ae86",
      career: { "tokyo-delivery": 3 }, rewardPuzzle: { fragments: 3, paint: 2 },
      weeklyCompletions: { "2026-11-30": ["2026-11-30-1"] }, unlockedAch: ["first-delivery"] }) });
    const profile = migrateLegacy(old.source, "timur-school-browser");
    profile.career.completedMissionIds = ["K01"];
    profile.story.choices["state:K-A"] = "seen";
    const db = await openProfileDatabase(indexedDB);
    try {
      await inTransaction(db, ["profiles"], "readwrite", tx => request(tx.objectStore("profiles").put(profile, "local")));
    } finally { db.close(); }
  });
  await page.goto(origin);

  await page.getByRole("button", { name: /^Телефон/ }).click();
  assert.equal(await button("Архив").count(), 0);
  await button("Рекорды").click();
  await page.getByText("Пока нет рекордов.").waitFor();
  assert.equal(await page.getByText("Ночной экспресс").count(), 0);
  await button("К смене").click();
  await button("Гараж").click();
  const garageWallet = (await readProfile()).wallet;
  await page.locator('[data-a="cars"]').click();
  const cards = await page.evaluate(() => window.TimurSchoolAcceptance.CAR_CATALOG);
  const roles = new Set();
  for (const card of cards) {
    await page.locator(`[data-a="inspect:${card.id}"]`).click();
    const detail = page.locator(".garage-detail");
    roles.add(await detail.locator(".garage-role").textContent());
    const rub = card.priceRub.toLocaleString("ru-RU");
    assert((await detail.textContent()).includes(`Цена ${rub} ₽`));
    assert((await detail.textContent()).includes(card.requiredCarId ? "Предыдущая машина" : "Стартовая машина"));
    assert((await detail.textContent()).includes("Доступно 53 000 ₽"));
    if (card.id === "350z") assert((await detail.textContent()).includes("Не хватает 22 000 ₽"));
  }
  assert.equal(roles.size, 13);
  await button("Сравнить на полигоне").click();
  for (const [mode, metric] of [
    ["Сухой слалом", "Боковой размах"], ["Мокрое торможение", "Тормозной путь"], ["Хрупкий ящик", "Целостность ящика"],
  ]) {
    await button(mode).click();
    const row = page.getByRole("row", { name: new RegExp(metric) });
    assert.equal(await row.locator("td").count(), 2);
    const numbers = await row.locator("td").allTextContents();
    console.log("Garage comparison", mode, numbers.join(" / "));
  }
  await button("Назад").click();
  await button("Назад").click();
  assert.deepEqual((await readProfile()).wallet, garageWallet);
  await page.locator('[data-a="part:engine"]').click();
  await button("Сравнить до и после").click();
  const distances = await page.getByRole("row", { name: /Путь вперёд за 12 с/ }).locator("td").allTextContents();
  assert.notEqual(distances[0], distances[1]);
  await button("Назад").click();
  await page.locator('[data-a="part:appearance"]').click();
  await page.locator('[data-a="livery-open"]').click();
  assert.equal(await button("Неон причала").getAttribute("aria-pressed"), "true");
  await button("Янтарь порта").click();
  await page.waitForFunction(async () => {
    const { openProfileDatabase, inTransaction, request } = window.TimurSchoolAcceptance;
    const db = await openProfileDatabase(indexedDB);
    try {
      const row = await inTransaction(db, ["profiles"], "readonly", tx => request(tx.objectStore("profiles").get("local")));
      return row.garage.looks.ae86?.wrap === "reward-1";
    } finally { db.close(); }
  });
  const wallet = (await readProfile()).wallet;
  await page.locator('[data-a="part:tires"]').click();
  await page.getByText("Больше бокового сцепления на входе и на выходе из дуги.", { exact: true }).waitFor();
  await button("Школа Сани").click();

  const waitVisible = async (target, seconds) => {
    const deadline = Date.now() + 120000;
    while (!(await target.isVisible()) && Date.now() < deadline) await page.clock.runFor(seconds * 1000);
    await target.waitFor();
  };
  const practiceResult = page.locator(".race-finish");
  for (const lesson of ["Срыв задней оси", "Удержание дуги", "Перекладка", "Линия лидера"]) {
    await button(lesson).click();
    await button("Смотреть показ").click();
    await waitVisible(practiceResult, 0.5);
    assert(await page.getByRole("heading", { name: "ПОКАЗ ЗАВЕРШЁН", exact: true }).isVisible(),
      await practiceResult.textContent());
    console.log("Physical demo completed", lesson);
    if (lesson === "Срыв задней оси") {
      await button("Попробовать самому").click();
      await page.locator('.hud[data-practice="true"]').waitFor();
      await page.keyboard.press("Escape");
      await page.locator('.shift-pause [data-a="settings"]').click();
      await button("Назад").click();
      assert.equal(await page.locator(".screen-wrap").getAttribute("data-screen"), "paused",
        "Leaving sound settings should preserve the current exercise");
      await button("Продолжить").click();
      await page.clock.runFor(3500);
      const idleX = await page.evaluate(() => window.__gameProbe().x);
      await page.clock.runFor(400);
      assert.equal(await page.evaluate(() => window.__gameProbe().x), idleX, "The car should wait at the start without gas.");
      const stick = page.locator("#tc-wheel");
      await stick.dispatchEvent("pointerdown", { pointerId: 2, pointerType: "touch", cancelable: true });
      await stick.dispatchEvent("pointermove", { pointerId: 2, pointerType: "touch", clientY: -52 });
      await page.clock.runFor(1200);
      await stick.dispatchEvent("pointerup", { pointerId: 2, pointerType: "touch" });
      const moving = await page.evaluate(startX => Boolean(window.__gameDebug?.practice?.())
        && window.__gameProbe().x > startX + 1, idleX);
      assert(moving, "The touch attempt must accelerate when the joystick is held forward.");
      await waitVisible(practiceResult, 0.5);
      assert.equal(await practiceResult.locator(".result-lines li").count(), 1);
      await button("Повторить тренировку").click();
      await waitVisible(practiceResult, 0.5);
      assert.equal(await practiceResult.locator(".result-lines li").count(), 1);
    }
    await button("К упражнениям").click();
  }
  assert.deepEqual((await readProfile()).wallet, wallet);
  await button("В гараж").click();
  await button("Назад в меню").click();

  await button("Продолжить смену").click();
  await page.getByRole("heading", { name: "Коробка без шума", exact: true }).waitFor();
  await button("На старт").click();
  const failed = page.locator("[data-season-receipt]");
  await waitVisible(failed, 0.5);
  await button("Подходящее упражнение").click();
  assert.equal(await button("Срыв задней оси").getAttribute("aria-pressed"), "true");
  assert.deepEqual((await readProfile()).wallet, wallet);
  console.log("Only season records are visible. Livery persisted. Touch drove a real attempt. A failed delivery opened its lesson. Practice and repetition made no payment.");
} finally {
  await browser.close();
}
