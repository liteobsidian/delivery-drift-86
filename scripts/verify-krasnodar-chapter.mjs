/** Run against a Season development server or verification build with VITE_SEASON_FIXTURE=0. */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";

const pilotBundle = await build({ stdin: { contents: `
  export { KRASNODAR_PACKAGE } from "./src/game/missions/content/krasnodar/package";
  export { createDeliveryPilot, createCompetitionPilot } from "./src/game/missions/content/krasnodar/acceptance-pilot";
  export { LIGHT_CYCLE, LIGHT_YELLOW } from "./src/game/config";
`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true, write: false, format: "iife", globalName: "KrasnodarAcceptance" });


const origin = process.argv[2];
if (!origin) throw new Error("Usage: node scripts/verify-krasnodar-chapter.mjs <dev-url> [--migrated] [--k02-only] [--fine|--clean] [--no-raster] [--virtual-clock] [--replay]");
const migrated = process.argv.includes("--migrated");
const k02Only = process.argv.includes("--k02-only");
const k02Mode = process.argv.includes("--fine") ? "fine" : process.argv.includes("--clean") ? "avenue" : "show";
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 660, height: 375 }, reducedMotion: "reduce",
    serviceWorkers: "block" });
  page.setDefaultTimeout(45000);
  const virtualClock = process.argv.includes("--virtual-clock");
  if (virtualClock) await page.clock.install();
  page.on("pageerror", error => console.error("pageerror", error.message));
  if (process.argv.includes("--no-raster")) await page.addInitScript(() => {
    // Preserve WebGL initialization and scene traversal while dropping draw calls for logic-only CI.
    for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
      WebGL2RenderingContext.prototype[method] = () => {};
    }
  });
  await page.addInitScript({ content: `${pilotBundle.outputFiles[0].text}
window.KrasnodarAcceptance = KrasnodarAcceptance;` });
  if (migrated) await page.addInitScript(() => {
    localStorage.setItem("delivery-drift-86-save-v2", JSON.stringify({ money: 12000, economyVersion: 1, deliveries: 17 }));
  });
  const button = name => page.getByRole("button", { name, exact: true });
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

  async function verifyReplay(id, saved) {
    const receipt = page.locator("[data-season-receipt]");
    const range = page.getByRole("slider", { name: "Позиция в повторе" });
    const advance = ms => virtualClock ? page.clock.runFor(ms) : page.waitForTimeout(ms);
    const poses = () => page.evaluate(() => ({
      player: window.__gameDebug.carVisualPosition(),
      rival: window.__gameDebug.scene.getObjectByName("season-rival")?.position.toArray(),
      traffic: window.__gameDebug.scene.getObjectByName("city-traffic")?.children
        .filter(car => car.visible).map(car => car.position.toArray()),
    }));

    await button("Смотреть повтор").click();
    await range.waitFor();
    await advance(80);
    assert.equal(await range.inputValue(), "0");
    const start = await poses();
    assert.equal(Boolean(start.rival), id === "K03");
    await range.evaluate(slider => {
      slider.valueAsNumber = Number(slider.max) * 0.55;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await advance(100);
    const middle = await poses();
    assert.notDeepEqual(middle.player, start.player);
    if (start.rival) assert.notDeepEqual(middle.rival, start.rival);
    else {
      assert(start.traffic?.length);
      assert.notDeepEqual(middle.traffic, start.traffic);
    }
    assert.equal(await page.locator(".hud").isVisible(), false);
    assert.equal(await page.evaluate(() => window.__gameDebug.destinationVisible()), false);

    const pausedAt = Number(await range.inputValue());
    await button("Смотреть").click();
    await advance(400);
    assert(Number(await range.inputValue()) > pausedAt);
    await button("Пауза").click();
    await range.focus();
    await range.press("End");
    await button("Сначала").click();
    assert(Number(await range.inputValue()) < pausedAt);
    await button("К результату").click();
    await receipt.waitFor();
    await button("Смотреть повтор").click();
    assert.equal(await range.inputValue(), "0");
    await range.focus();
    await page.keyboard.press("Escape");
    await receipt.waitFor();
    assert.deepEqual(await readSave(), saved);
    console.log(`${id} replay verified: recorded car poses, seek, play, pause, restart, reopening and unchanged save.`);
  }

  async function installPilot(id, mode) {
    await page.evaluate(async ({ id, mode }) => {
      const { KRASNODAR_PACKAGE, createDeliveryPilot, createCompetitionPilot, LIGHT_CYCLE, LIGHT_YELLOW } = window.KrasnodarAcceptance;
      const card = KRASNODAR_PACKAGE.storyCards.find(card => card.mission.missionId === id);
      const carPilot = card.mission.family === "delivery" && createDeliveryPilot(card, mode);
      let competitionPilot;
      let wasChasing;
      let lapTick = 0;
      let priorX, priorZ;
      let trace = [];
      window.krasnodarTrace = trace;
      window.__gameDebug.setSeasonPilot(frame => {
        const { car, rival, nextGate, tick, chasing, stopIndex, signals } = frame;
        if (tick % 120 === 0) trace.push({ tick, x: car.pos.x, z: car.pos.z, hp: car.hp, speed: car.speed, gate: nextGate?.id, chasing, signals });
        if (carPilot) {
          const signal = signals.find(light => light.x === -11 && light.z === -40);
          const nearApproach = id === "K02" && signal && car.pos.z > -65 && car.pos.z < -48.6 && Math.abs(car.pos.x + 11) < 6;
          const red = signal && signal.timer < LIGHT_CYCLE + LIGHT_YELLOW;
          const waiting = nearApproach && (mode === "fine" ? !red : red) && car.pos.z > -59;
          return carPilot(car, stopIndex, waiting);
        }
        const relocatedAtGrid = priorX !== undefined && Math.hypot(car.pos.x - priorX, car.pos.z - priorZ) > 12;
        priorX = car.pos.x;
        priorZ = car.pos.z;
        if (!competitionPilot || wasChasing !== chasing || relocatedAtGrid) {
          competitionPilot = createCompetitionPilot(card, chasing);
          wasChasing = chasing;
          lapTick = 0;
        }
        return competitionPilot.command(car, rival, lapTick++, nextGate, false, 1);
      });
    }, { id, mode });
  }

  const selectVaz = async () => {
    await button("Гараж").click();
    await page.locator('[data-a="cars"]').click();
    await page.locator('[data-a="inspect:vaz2107turbo"]').click();
    await page.locator('[data-a="select:vaz2107turbo"]').click();
    await button("Выбрана").waitFor();
    await button("Назад").click();
    await button("Назад в меню").click();
  };
  await page.goto(origin);
  if (migrated) await selectVaz();
  await button("Начать смену").click();
  await button("Пропустить сцену").click();
  const names = ["До открытия", "Коробка без шума", "Свет над боксами", "Сцена на месте", "Держи линию", "До ворот мастерской"];
  for (let index = 0; index < names.length; index++) {
    const id = `K0${index + 1}`;
    await page.getByRole("heading", { name: names[index], exact: true }).waitFor();
    await installPilot(id, index === 1 ? k02Mode : migrated ? "yard" : "avenue");
    console.log(`Starting ${id} · ${migrated ? "migrated" : "clean"}`);
    await button("На старт").click();
    const receipt = page.locator("[data-season-receipt]");
    try {
      if (virtualClock) {
        const deadline = Date.now() + 240_000;
        while (!(await receipt.isVisible()) && Date.now() < deadline) await page.clock.runFor(500);
      }
      await receipt.waitFor({ timeout: 240_000 });
      const { attempts, profile } = await readSave();
      const entry = attempts.find(attempt => attempt.plan.missionId === id);
      assert.equal(entry?.state, "committed");
      assert.equal(entry.result.status, entry.plan.family === "delivery" ? "completed" : "won",
        JSON.stringify({ reason: entry.result.reason, show: entry.result.metrics.showPasses, body: entry.result.vehicle }));
      const { balanceBefore, balanceAfter, lines, walletDelta } = entry.receipt;
      assert.equal(balanceAfter, balanceBefore + lines.reduce((sum, line) => sum + line.amount, 0));
      assert.equal(balanceAfter, profile.wallet.earnedRub + profile.wallet.legacyRub);
      if (process.argv.includes("--replay") && (id === "K01" || id === "K03")) {
        await verifyReplay(id, { attempts, profile });
        if (id === "K03") break;
      }
      if (id === "K02") {
        if (k02Mode === "show") assert(lines.some(line => line.kind === "show-tip" && line.amount > 0));
        else if (k02Mode === "fine") assert(lines.some(line => line.kind === "fine" && line.amount === -800));
        else assert.deepEqual(lines.map(line => line.kind), ["base", "service-tip"]);
      }
      console.log(`${id} ${(entry.result.elapsedTicks / 60).toFixed(2)} s · ${lines.map(line => `${line.kind} ${line.amount}`).join(", ")} · ${walletDelta} ₽ → ${balanceAfter} ₽`);
      if (id === "K06") {
        const { player, rival } = entry.result.metrics.sprint;
        assert(player.raw >= 30 && player.raw <= 45);
        assert.equal(player.splits.filter(split => split.gateId.startsWith("k06-split")).length, 2);
        assert(rival.raw - player.raw < 4);
        console.log(`K06 player ${player.raw.toFixed(3)} s · Костян ${rival.raw.toFixed(3)} s · margin ${(rival.raw - player.raw).toFixed(3)} s`);
      }
      if (id === "K02" && k02Only) break;
    } catch (error) {
      console.error(await page.evaluate(() => window.krasnodarTrace?.slice(-10)));
      throw error;
    }

    if (id === "K06") {
      await button("Продолжить смену").click();
      if (migrated) {
        await button("Дальше").click();
        await page.getByText("Я теперь с Костяном, ты с Алёнкой.", { exact: false }).waitFor();
        await button("Дальше").click();
      } else {
        await button("Пропустить сцену").click();
      }
      const choice = page.getByRole("group", { name: "Выбери ответ" });
      await choice.waitFor();
      await page.mouse.click(530, 130);
      assert.equal(await choice.isVisible(), true);
      await page.mouse.click(80, 130);
      await page.getByText("Я теперь с Костяном, ты с Алёнкой.", { exact: false }).waitFor();
      await button("Дальше").click();
      await choice.waitFor();
      await button(migrated ? "Оставить запись клуба" : "Добавить кадр Сони").click();
      await button("Продолжить").click();
      const saved = await readSave();
      assert.equal(saved.profile.career.pendingInvitationId, "invite:S01");
      assert.deepEqual(saved.profile.career.completedMissionIds, ["K01", "K02", "K03", "K04", "K05", "K06"]);
      assert(saved.profile.story.eventIds.includes("K-D"));
      assert.equal(saved.profile.story.choices.publicPhoto, migrated ? "private" : "include");
      const invite = page.getByRole("button", { name: "Принять приглашение", exact: true });
      if (!(await invite.isVisible())) await page.getByRole("button", { name: /^Телефон/ }).click();
      await invite.click();
      await page.getByText("Сочи · Сервис у подъёма", { exact: true }).waitFor();
      console.log("The real K-D choice and Sochi invitation persisted in IndexedDB.");
      break;
    }

    if (id === "K04" && !migrated) {
      await button("К смене").click();
      await button("Гараж").click();
      await page.locator('[data-a="cars"]').click();
      await page.locator('[data-a="inspect:ae86"]').click();
      await page.locator('[data-a="buy:ae86"]').click();
      await button("Выбрана").waitFor();
      await page.reload();
      const { profile } = await readSave();
      assert.equal(profile.garage.selectedCarId, "ae86");
      assert(profile.garage.ownedById.ae86);
      assert(profile.story.eventIds.includes("K-C"));
      await selectVaz();
      console.log("Purchased AE86 for 30,000 ₽ and verified it after a full reload; selected the VAZ for the remaining controls.");
    }
    await button("Продолжить смену").click();
    if (id === "K02" || id === "K04") {
      const sceneTitle = id === "K02" ? "Отдельный показ" : "Две подписи";
      await page.getByRole("heading", { name: sceneTitle, exact: true }).waitFor();
      await button("Пропустить сцену").click();
    }
  }
} finally {
  await browser.close();
}
