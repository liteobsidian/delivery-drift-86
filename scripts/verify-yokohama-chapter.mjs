/** Pass a hosted season verification build. The fixture establishes only previously completed chapters. */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const origin = process.argv[2];
if (!origin) throw new Error("Usage: node scripts/verify-yokohama-chapter.mjs <verification-url> [--street] [--raster]");
const useStreet = process.argv.includes("--street");
const bundle = await build({ stdin: { contents: `
  export { newOwnedCar, newProfile } from "./src/game/profile/model";
  export { openProfileDatabase, inTransaction, request } from "./src/game/profile/database";
  export { YOKOHAMA_PACKAGE } from "./src/game/missions/content/yokohama/package";
  export { createPortCompetitionPilot, createPortDeliveryPilot } from "./src/game/missions/content/yokohama/acceptance-pilot";
`, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" },
  bundle: true, write: false, format: "iife", globalName: "YokohamaAcceptance" });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 660, height: 375 }, reducedMotion: "reduce", serviceWorkers: "block" });
  page.setDefaultTimeout(45000);
  await page.clock.install();
  await page.addInitScript({ content: `${bundle.outputFiles[0].text}\nwindow.YokohamaAcceptance = YokohamaAcceptance;` });
  if (!process.argv.includes("--raster")) await page.addInitScript(() => {
    for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
      WebGL2RenderingContext.prototype[method] = () => {};
    }
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const readSave = () => page.evaluate(async () => {
    const { openProfileDatabase, inTransaction, request } = window.YokohamaAcceptance;
    const db = await openProfileDatabase(indexedDB);
    try {
      return await inTransaction(db, ["profiles", "attempts"], "readonly", async tx => ({
        profile: await request(tx.objectStore("profiles").get("local")),
        attempts: await request(tx.objectStore("attempts").getAll()),
      }));
    } finally { db.close(); }
  });

  await page.route("**/__yokohama_entry", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Yokohama fixture</title>" }));
  await page.goto(new URL("/__yokohama_entry", origin).href);
  await page.evaluate(() => {
    const { newProfile, newOwnedCar, openProfileDatabase, inTransaction, request } = window.YokohamaAcceptance;
    const profile = newProfile("yokohama-browser");
    const previous = ["K", "S", "Q", "P"];
    profile.career.completedMissionIds = previous.flatMap(prefix => [1, 2, 3, 4, 5, 6].map(number => prefix + "0" + number));
    profile.career.invitationId = "P01";
    profile.career.pendingInvitationId = "invite:Y01";
    profile.story.eventIds = previous.flatMap(prefix => ["A", "B", "C", "D"].map(letter => prefix + "-" + letter));
    for (const scene of profile.story.eventIds) {
      if (scene !== "P-D") profile.story.choices["state:" + scene] = "seen";
    }
    profile.wallet.earnedRub = 60000;
    profile.garage.ownedById.ae86 = newOwnedCar();
    profile.garage.ownedById.ae86.tuning.tires = 1;
    profile.garage.ownedById.ae86.body.hp = 91;
    return openProfileDatabase(indexedDB).then(async db => {
      try {
        await inTransaction(db, ["profiles"], "readwrite", tx => request(tx.objectStore("profiles").put(profile, "local")));
      } finally { db.close(); }
    });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: /^Телефон/ }).click();
  await page.getByText("Приглашение можно принять после заключительной сцены текущего города.", { exact: true }).waitFor();
  assert.equal(await button("Принять приглашение").count(), 0);
  assert.equal((await readSave()).profile.career.invitationId, "P01");
  await page.locator("article").filter({ has: page.getByRole("heading", { name: "Протокол и смета", exact: true }) })
    .getByRole("button", { name: "Читать сцену", exact: true }).click();
  await page.getByText(/Я согласен отправить Мике полную запись/).waitFor();
  await button("Пропустить сцену").click();
  await button("Принять приглашение").click();
  await page.getByText("Ёкохама · Клубный бокс у причала", { exact: true }).waitFor();
  await button("Дальше").click();
  await page.getByText(/держусь левой полосы/).waitFor();
  await button("Пропустить сцену").click();
  const firstProfile = (await readSave()).profile;
  assert.equal(firstProfile.career.invitationId, "Y01");
  assert.deepEqual(Object.keys(firstProfile.garage.ownedById).sort(), ["ae86", "vaz2107turbo"]);
  assert.equal(firstProfile.wallet.earnedRub, 60000);

  async function select(carId) {
    await button("Гараж").click();
    await page.locator('[data-a="cars"]').click();
    await page.locator(`[data-a="inspect:${carId}"]`).click();
    await page.locator(`[data-a="select:${carId}"]`).click();
    await button("Выбрана").waitFor();
    await button("Назад").click();
    await button("Назад в меню").click();
  }
  await select("ae86");
  await page.getByText(/местный экземпляр с твоими настройками/).waitFor();
  let selected = (await readSave()).profile;
  assert.equal(selected.garage.selectedCarId, "ae86");
  assert.deepEqual(selected.garage.ownedById.ae86, firstProfile.garage.ownedById.ae86);
  assert.equal(selected.wallet.earnedRub, firstProfile.wallet.earnedRub);
  await select("vaz2107turbo");
  await page.getByText(/доставлена клубом/).waitFor();

  const titles = ["Из бокса на причал", "Кадр до сборки", "Портовая прямая", "Перед сменой крана", "Одна геометрия", "У склада, на выходе"];
  const modes = [useStreet ? "boulevard" : "show", useStreet ? "street" : "overpass", undefined, useStreet ? "boulevard" : "terminal"];
  for (const [index, title] of titles.entries()) {
    const id = "Y0" + (index + 1);
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    await page.evaluate(({ id, mode, inside }) => {
      const { YOKOHAMA_PACKAGE, createPortCompetitionPilot, createPortDeliveryPilot } = window.YokohamaAcceptance;
      const card = YOKOHAMA_PACKAGE.storyCards.find(card => card.mission.missionId === id);
      const carPilot = mode ? createPortDeliveryPilot(card, mode) : undefined;
      let pilot, previousRole, x, z, ticks = 0;
      const trace = [];
      window.portTrace = trace;
      window.__gameDebug.setSeasonPilot(frame => {
        const { car, rival, nextGate, tick, chasing, stopIndex, terminalClosed } = frame;
        if (tick % 120 === 0) trace.push({ tick, x: car.pos.x, z: car.pos.z, hp: car.hp, speed: car.speed, gate: nextGate?.id, chasing, terminalClosed });
        if (carPilot) return carPilot(car, stopIndex, terminalClosed);
        const restarted = x !== undefined && Math.hypot(car.pos.x - x, car.pos.z - z) > 12;
        x = car.pos.x;
        z = car.pos.z;
        if (!pilot || previousRole !== chasing || restarted) {
          pilot = createPortCompetitionPilot(card, chasing, inside);
          previousRole = chasing;
          ticks = 0;
        }
        return pilot.command(car, rival, ticks++, nextGate, false, 1);
      });
    }, { id, mode: modes[index], inside: id === "Y06" && !useStreet });
    console.log("Starting", id);
    await button("На старт").click();
    const receipt = page.locator("[data-season-receipt]");
    try {
      const deadline = Date.now() + 180_000;
      while (!(await receipt.isVisible()) && Date.now() < deadline) await page.clock.runFor(500);
      await receipt.waitFor();
      const { attempts, profile } = await readSave();
      const entry = attempts.find(attempt => attempt.plan.missionId === id);
      assert.equal(entry?.state, "committed");
      assert.equal(entry.result.status, entry.plan.family === "delivery" ? "completed" : "won",
        JSON.stringify({ reason: entry.result.reason, show: entry.result.metrics.showPasses,
          body: entry.result.vehicle, raw: entry.result.metrics.sprint && [entry.result.metrics.sprint.player.raw, entry.result.metrics.sprint.rival.raw] }));
      const { balanceAfter, balanceBefore, lines } = entry.receipt;
      assert.equal(balanceAfter, balanceBefore + lines.reduce((sum, line) => sum + line.amount, 0));
      assert.equal(profile.wallet.earnedRub, balanceAfter);
      assert.deepEqual(profile.garage.ownedById.ae86, firstProfile.garage.ownedById.ae86);
      if (id === "Y01" && !useStreet) assert(lines.some(line => line.kind === "show-tip" && line.source === "terminal"));
      if (id === "Y05") assert.deepEqual(entry.result.metrics.tandem[0].map(pass => pass.player.role), ["chase", "lead"]);
      if (id === "Y06") {
        assert(entry.result.metrics.sprint.player.splits.some(split => split.gateId === (useStreet ? "y06-outside" : "y06-inside")));
        assert.equal(profile.career.pendingInvitationId, "invite:T01");
      }
      console.log(`${id} ${(entry.result.elapsedTicks / 60).toFixed(2)} s · ${lines.map(line => `${line.kind} ${line.amount}`).join(", ")} · ${balanceAfter} ₽`);
    } catch (error) {
      console.error(await page.evaluate(() => window.portTrace?.slice(-10)));
      throw error;
    }
    await button("Продолжить смену").click();
    if (id === "Y02" || id === "Y04" || id === "Y06") await button("Пропустить сцену").click();
  }

  await button("Принять приглашение").click();
  await page.getByText(/Токио · Магазин на Одайбе/).waitFor();
  const { profile } = await readSave();
  assert.equal(profile.career.invitationId, "T01");
  assert.deepEqual(Object.keys(profile.garage.ownedById).sort(), ["ae86", "vaz2107turbo"]);
  console.log("Y-A through Y-D processed. Tokyo invitation accepted. Ownership, selected stock VAZ and prior AE86 identity preserved.");
} finally {
  await browser.close();
}
