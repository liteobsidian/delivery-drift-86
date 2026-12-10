/** Persistence and content integration. The city driving tests cover physical results separately. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { driveBakery } from "./drive-bakery.mjs";
import { checkPostseason } from "./check-postseason.mjs";
import { graphicsArgs } from "./verification-graphics.mjs";

process.env.VITE_GAME_RELEASE = "season";
process.env.VITE_SEASON_FIXTURE = "0";
const shots = process.env.SEASON_SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

async function checkInvitationUI(browser, context, origin, missionId) {
  const copy = await browser.newContext({ storageState: await context.storageState({ indexedDB: true }),
    viewport: missionId ? { width: 960, height: 600 } : { width: 670, height: 375 }, reducedMotion: "reduce" });
  let page;
  const errors = [];
  try {
    page = await copy.newPage();
    page.setDefaultTimeout(90000);
    page.setDefaultNavigationTimeout(120000);
    const fastPostseason = !missionId && process.argv.includes("--fast-postseason");
    if (fastPostseason) {
      await page.clock.install();
      await page.addInitScript(() => {
        for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
          WebGL2RenderingContext.prototype[method] = () => {};
        }
      });
    }
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    if (!missionId) {
      await page.getByRole("button", { name: "Продолжить смену", exact: true }).click();
      await page.getByRole("button", { name: "К титрам", exact: true }).click();
      await page.getByRole("button", { name: "Продолжить работу", exact: true }).click();
      await page.getByRole("heading", { name: "Работа", exact: true }).waitFor();
      assert.equal(await page.getByLabel("Город").locator("option").count(), 6);
      const offer = page.locator("article").filter({ has: page.getByRole("heading", { name: "Выпечка по проспекту" }) });
      await offer.getByRole("button", { name: "Выбрать предложение" }).click();
      await page.getByRole("button", { name: "Принять заказ" }).click();
      await page.getByRole("button", { name: "На старт", exact: true }).click();
      await driveBakery(page);
      console.log("Post-credits bakery delivery started with keyboard input");
      const receipt = page.locator("[data-season-receipt]");
      if (fastPostseason) {
        for (let seconds = 0; seconds < 90 && !(await receipt.isVisible()); seconds++) await page.clock.runFor(1000);
      }
      await receipt.waitFor({ timeout: fastPostseason ? 5000 : 300000 });
      if (shots) await page.screenshot({ path: join(shots, "post-credits-bakery-receipt.png") });
      await page.reload({ waitUntil: "domcontentloaded" });
      const after = await page.evaluate(async () => {
        const { ProfileRepository } = await import("/src/game/profile/repository.ts");
        const repo = new ProfileRepository();
        try {
          const entry = await repo.latestResult(), { snapshot } = await repo.load();
          return { id: entry?.result.missionId, delta: entry?.receipt.walletDelta, credits: snapshot.career.creditsCompleted,
            balance: snapshot.wallet.legacyRub + snapshot.wallet.earnedRub };
        } finally { repo.close(); }
      });
      assert.equal(after.id, "FW-K-OB");
      assert.equal(after.credits, true);
      assert.ok(after.delta > 0);
      assert.equal(after.balance, 771240 + after.delta);
      console.log(`Paid post-credits bakery delivery through the keyboard: ${after.delta} RUB, reloaded balance ${after.balance}`);
    } else {
      await page.getByRole("button", { name: /^Телефон/ }).click();
      await page.getByRole("button", { name: "Принять приглашение" }).click();
      await page.getByRole("button", { name: "Пропустить сцену" }).click();
      const start = page.getByRole("button", { name: "На старт", exact: true });
      const defer = page.getByRole("button", { name: "Решить позже" });
      await start.or(defer).first().waitFor();
      if (await defer.isVisible()) await defer.click();
      const expectedTitle = await page.evaluate(async id => {
        const { getStoryCard } = await import("/src/game/missions/content/registry.ts");
        return getStoryCard(id).title;
      }, missionId);
      await page.getByRole("heading", { name: expectedTitle, exact: true }).waitFor();
      await start.click();
      await page.locator(".hud[data-season]").waitFor();
      await page.waitForFunction(() => window.__gameDebug?.seasonDrivingState()?.phase === "running");
      await page.keyboard.down("ArrowUp");
      try {
        await page.waitForFunction(() => parseInt(document.querySelector(".hud-speed")?.textContent ?? "", 10) > 10);
      } catch (error) {
        const state = await page.evaluate(() => window.__gameDebug?.seasonDrivingState());
        throw new Error(`${missionId} failed to accelerate: ${JSON.stringify(state)}; ${errors.join(", ")}`, { cause: error });
      } finally { await page.keyboard.up("ArrowUp"); }
      if (shots) await page.screenshot({ path: join(shots, missionId + "-start.png") });
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    const state = await page?.evaluate(() => ({
      headings: [...document.querySelectorAll("h1, h2, [role=heading]")]
        .filter(node => node.getClientRects().length).map(node => node.textContent),
      hud: document.querySelector(".hud")?.innerText,
      car: window.__gameDebug?.seasonDrivingState(),
      trace: window.trace?.slice(-12),
    })).catch(() => undefined);
    const evidence = JSON.stringify({ missionId: missionId ?? "FW-K-OB", state, errors });
    if (shots) {
      await writeFile(join(shots, `${missionId ?? "post-credits-bakery"}-failure.json`), evidence);
      await page?.screenshot({ path: join(shots, `${missionId ?? "post-credits-bakery"}-failure.png`), timeout: 15000 }).catch(() => {});
    }
    throw new Error(`Chapter browser check failed: ${evidence}`, { cause: error });
  } finally { await copy.close(); }
}

const server = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, plugins: [{
  name: "chapter-acceptance",
  configureServer(dev) {
    dev.middlewares.use("/chapter-check", (_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><title>Chapter acceptance</title>");
    });
  },
}] });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: graphicsArgs });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  for (const migrated of [false, true]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(120000);
    await page.goto(origin + "/chapter-check", { waitUntil: "domcontentloaded" });
    const start = await page.evaluate(async imported => {
      if (imported) localStorage.setItem("delivery-drift-86-save-v2", JSON.stringify({
        economyVersion: 1, money: 76074, ownedCars: ["ae86"], carId: "ae86",
      }));
      const { ProfileRepository } = await import("/src/game/profile/repository.ts");
      const repo = new ProfileRepository();
      const load = await repo.load();
      const ready = load.kind === "new" ? await repo.createProfile() : load;
      if (ready.kind !== "ready") throw new Error(`Could not open profile: ${ready.kind}`);
      repo.close();
      return { id: ready.snapshot.profileId, car: ready.snapshot.garage.selectedCarId };
    }, migrated);
    assert.equal(start.car, migrated ? "ae86" : "vaz2107turbo");
    for (const [prefix, next, nextCity, count] of [
      ["K", "S01", "sochi", 6], ["S", "Q01", "kazan", 12], ["Q", "P01", "spb", 18],
      ["P", "Y01", "yokohama", 24], ["Y", "T01", "tokyo", 30], ["T", undefined, undefined, 36],
    ]) {
      const chapter = await page.evaluate(async ({ prefix, next, migrated }) => {
        const { ProfileRepository } = await import("/src/game/profile/repository.ts");
        const { getStoryCard, compileRunPlan } = await import("/src/game/missions/content/registry.ts");
        const { settleAttempt } = await import("/src/game/missions/settle.ts");
        const { projectHome } = await import("/src/game/ui/models.ts");
        const repo = new ProfileRepository();
        try {
          const { snapshot } = await repo.load();
          const vehicle = { carId: snapshot.garage.selectedCarId, tune: {} };
          const { SeasonCommands } = await import("/src/game/ui/commands.ts");
          const { ProfileStore } = await import("/src/game/storage.ts");
          const { resolveScene } = await import("/src/game/story/resolve.ts");
          const store = new ProfileStore(repo, snapshot);
          const commands = new SeasonCommands(store);
          async function readScene(sceneId) {
            const scene = resolveScene(sceneId, store.snapshot);
            if (!scene || !store.snapshot.story.eventIds.includes(sceneId)) throw new Error("Missing " + sceneId);
            const write = action => commands.writeStory({ sceneId, sceneVersion: scene.sceneVersion,
              opId: crypto.randomUUID(), ...action });
            if (!await write({ kind: "show", beatId: scene.beats[0].id })) throw new Error("Cannot open " + sceneId);
            const beat = scene.beats.find(item => item.choice);
            if (beat && !store.snapshot.story.choices[beat.choice.key]) {
              const option = beat.choice.options[migrated ? beat.choice.options.length - 1 : 0][0];
              if (!await write({ kind: "choose", beatId: beat.id, key: beat.choice.key, option })) throw new Error("Choice " + sceneId);
            }
            if (!await write({ kind: "exit", state: "seen" })) throw new Error("Cannot leave " + sceneId);
          }
          await readScene(prefix + "-A");
          const before = snapshot.wallet.legacyRub + snapshot.wallet.earnedRub;
          let delta = 0;
          let latest;
          for (let index = 1; index <= 6; index++) {
            const id = `${prefix}0${index}`;
            const card = getStoryCard(id);
            if (!card || projectHome((await repo.load()).snapshot).mission?.mission.missionId !== id) {
              throw new Error(`Board cannot start ${id}`);
            }
            if (!await commands.enterBrief(id)) throw new Error("Brief unavailable " + id);
            const plan = compileRunPlan(card, vehicle);
            const attempt = await repo.beginAttempt(plan);
            if (attempt.kind !== "started") throw new Error(`${id} start: ${attempt.kind}`);
            const delivery = plan.family === "delivery";
            const result = settleAttempt(plan, { attemptId: attempt.attemptId, status: delivery ? "completed" : "won",
              reason: delivery ? "delivered" : "winner", elapsedTicks: 3000,
              metrics: delivery ? { cargoIntegrity: 1 } : { recordElapsedTicks: 3000 }, violations: [],
              vehicle: { carId: vehicle.carId, maxHp: 100, hp: 100 } });
            latest = await repo.commitResult(result);
            if (latest.kind !== "committed") throw new Error(`${id} commit: ${latest.kind}`);
            const duplicate = await repo.commitResult(result);
            if (duplicate.kind !== "alreadyCommitted" || duplicate.receipt.balanceAfter !== latest.receipt.balanceAfter) {
              throw new Error(`Duplicate ${id} receipt changed the wallet`);
            }
            delta += latest.receipt.walletDelta;
            store.acceptSnapshot(latest.snapshot);
            if (id === "T06" && (await repo.completeCredits(latest.snapshot.revision)).kind === "saved") {
              throw new Error("Credits accepted before the final scene");
            }
            if (index === 6 && next) {
              const invitationId = `invite:${next}`;
              if (projectHome(latest.snapshot).canArrive || (await repo.arriveChapter(invitationId)).kind !== "invalid") {
                throw new Error(`Invitation ${invitationId} was accepted before ${prefix}-D`);
              }
            }
            if (index % 2 === 0) await readScene(prefix + "-" + ({ 2: "B", 4: "C", 6: "D" })[index]);
          }
          const final = store.snapshot, home = projectHome(final);
          const expected = before + delta;
          if (final.wallet.legacyRub + final.wallet.earnedRub !== expected) throw new Error(`${prefix} cash mismatch`);
          const lastStage = getStoryCard(next);
          const early = lastStage && await repo.beginAttempt(compileRunPlan(lastStage, vehicle));
          if (early?.kind === "started") throw new Error("Mission started before invitation was accepted");
          return { id: final.profileId, invitation: final.career.pendingInvitationId, canArrive: home.canArrive,
            city: home.invitation?.cityId, balance: expected, scenes: final.story.eventIds };
        } finally { repo.close(); }
      }, { prefix, next, migrated });
      assert.equal(chapter.id, start.id);
      assert.equal(chapter.city, nextCity);
      assert.equal(chapter.invitation ?? undefined, next ? `invite:${next}` : undefined);
      assert.equal(chapter.canArrive, Boolean(next));
      assert.ok(["A", "B", "C", "D"].every(slot => chapter.scenes.includes(`${prefix}-${slot}`)));
      if (!migrated && !process.argv.includes("--state-only")
        && (!next || !process.argv.includes("--postseason-ui-only"))) {
        await checkInvitationUI(browser, context, origin, next);
      }
      await page.reload({ waitUntil: "domcontentloaded" });
      const arrived = await page.evaluate(async ({ next }) => {
        const { ProfileRepository } = await import("/src/game/profile/repository.ts");
        const { projectHome } = await import("/src/game/ui/models.ts");
        const repo = new ProfileRepository();
        try {
          const ready = await repo.load();
          const advance = next ? await repo.arriveChapter(`invite:${next}`) : await repo.completeCredits(ready.snapshot.revision);
          const { snapshot } = await repo.load();
          return { kind: advance.kind, id: projectHome(snapshot).mission?.mission.missionId,
            count: snapshot.career.completedMissionIds.length, pending: snapshot.career.pendingInvitationId,
            credits: snapshot.story.eventIds.filter(id => id === "credits-completed").length };
        } finally { repo.close(); }
      }, { next });
      assert.equal(arrived.kind, "saved");
      assert.equal(arrived.id, next);
      assert.equal(arrived.count, count);
      assert.equal(arrived.credits, next ? 0 : 1);
      if (!next) assert.equal(chapter.balance, migrated ? 839314 : 771240);
      console.log(`${migrated ? "Imported" : "Fresh"} ${prefix}06 → ${chapter.invitation ?? "credits"}, ${chapter.balance} RUB`);
    }
    if (!migrated) console.log("Post-season transactions:", await page.evaluate(checkPostseason));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
