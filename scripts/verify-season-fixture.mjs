/**
 * UI and keyboard smoke for T06. Start a separate season fixture server with
 * VITE_GAME_RELEASE=season VITE_SEASON_FIXTURE=1 and pass its origin here.
 */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.argv[2] ?? "http://127.0.0.1:3036";
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 565 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (row, key) {
      if (this.name === "attempts" && row?.state === "committed" && sessionStorage.getItem("test-abort-commit") === "1") {
        sessionStorage.removeItem("test-abort-commit");
        this.transaction.abort();
      }
      return put.call(this, row, key);
    };
  });

  async function persisted() {
    return page.evaluate(async () => {
      const open = indexedDB.open("delivery-drift-profile", 1);
      const db = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const transaction = db.transaction(["profiles", "attempts"], "readonly");
      const read = (req) => new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        const [profile, attempts] = await Promise.all([
          read(transaction.objectStore("profiles").get("local")),
          read(transaction.objectStore("attempts").getAll()),
        ]);
        return { balance: profile.wallet.legacyRub + profile.wallet.earnedRub, attempts };
      } finally {
        db.close();
      }
    });
  }

  async function startCard() {
    await page.locator('[data-a="season-card"]').click();
    await page.locator('[data-a="season-start"]').click();
    await page.locator(".hud[data-season]").waitFor();
  }

  async function driveToBay() {
    await page.locator(".race-countdown").waitFor({ state: "hidden" });
    await page.keyboard.down("ArrowUp");
    // The bay radius is 5 m; the rounded HUD distance must indicate that the car is already inside.
    await page.waitForFunction(() => Number.parseInt(document.querySelector(".hud-route-distance")?.textContent ?? "", 10) <= 4);
    await page.keyboard.up("ArrowUp");
    await page.keyboard.down("ArrowDown");
    await page.waitForFunction(() => Number.parseInt(document.querySelector(".hud-speed")?.textContent ?? "", 10) <= 3);
    await page.keyboard.up("ArrowDown");
  }

  await page.goto(origin);
  await page.locator('[data-a="play"]').click();
  const initial = await persisted();
  await startCard();
  await page.keyboard.press("Escape");
  await page.locator('[data-a="quit"]').click();
  await page.locator('[data-a="season-card"]').waitFor();
  const cancelled = await persisted();
  assert.equal(cancelled.balance, initial.balance);
  assert.equal(cancelled.attempts.at(-1)?.state, "abandoned");
  console.log("Cancel left the wallet unchanged");

  await page.evaluate(() => sessionStorage.setItem("test-abort-commit", "1"));
  await startCard();
  await driveToBay();
  await page.locator('[data-a="season-save"]').waitFor();
  const unconfirmed = await persisted();
  assert.equal(unconfirmed.balance, initial.balance);
  const pending = unconfirmed.attempts.find((attempt) => attempt.state === "active");
  assert.ok(pending);
  assert.equal(await page.locator("[data-season-receipt]").count(), 0);

  await page.locator('[data-a="season-save"]').click();
  const receipt = page.locator("[data-season-receipt]");
  await receipt.waitFor();
  assert.equal(await receipt.locator("h2").textContent(), "Заказ принят");
  const paid = await persisted();
  const committed = paid.attempts.find((attempt) => attempt.attemptId === pending.attemptId);
  assert.equal(committed?.state, "committed");
  assert.equal(committed?.receipt.walletDelta, 11200);
  assert.equal(paid.balance, initial.balance + 11200);
  console.log("Keyboard delivery retried the same transaction and credited 11,200 ₽ once");

  await page.reload();
  await page.locator('[data-a="play"]').click();
  await page.locator('[data-a="season-history"]').click();
  await receipt.waitFor();
  assert.equal(await receipt.locator("h2").textContent(), "Заказ принят");
  const reloaded = await persisted();
  assert.equal(reloaded.balance, paid.balance);
  assert.deepEqual(reloaded.attempts.find((attempt) => attempt.attemptId === pending.attemptId)?.receipt, committed.receipt);
  assert.deepEqual(errors, []);
  console.log("Reload preserved the balance and confirmed receipt");
} finally {
  await browser.close();
}
