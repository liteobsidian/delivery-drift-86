/** Run against local Vite with VITE_GAME_RELEASE=season and fixture disabled. */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.argv[2];
if (!origin) throw new Error("Usage: node scripts/verify-spb-chapter.mjs <dev-url>");
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, reducedMotion: "reduce" });
  page.on("pageerror", error => console.error("pageerror", error.message));
  page.setDefaultTimeout(25000);
  const simulateDisplay = process.argv.includes("--virtual-clock");
  if (simulateDisplay) {
    await page.clock.install();
    await page.addInitScript(() => {
      for (const method of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
        WebGL2RenderingContext.prototype[method] = () => {};
      }
    });
  }
  await page.goto(origin);
  const seeded = await page.evaluate(async () => {
    const { ProfileRepository } = await import("/src/game/profile/repository.ts");
    const { getStoryCard, compileRunPlan } = await import("/src/game/missions/content/registry.ts");
    const { settleAttempt } = await import("/src/game/missions/settle.ts");
    const repo = new ProfileRepository();
    try {
      if ((await repo.load()).kind === "new") await repo.createProfile();
      for (const [prefix, after] of [["K", "S01"], ["S", "Q01"], ["Q", "P01"]]) {
        for (let n = 1; n <= 6; n++) {
          const card = getStoryCard(`${prefix}0${n}`);
          const plan = compileRunPlan(card, { carId: "vaz2107turbo", tune: {} });
          const attempt = await repo.beginAttempt(plan);
          if (attempt.kind !== "started") throw new Error(`Start ${card.mission.missionId}: ${attempt.kind}`);
          const result = await repo.commitResult(settleAttempt(plan, { attemptId: attempt.attemptId, status: plan.family === "delivery" ? "completed" : "won",
            reason: "preceding-chapter", elapsedTicks: 1500, metrics: { cargoIntegrity: 1, recordElapsedTicks: 1500 }, violations: [],
            vehicle: { carId: plan.vehicle.carId, maxHp: 100, hp: 100 } }));
          if (result.kind !== "committed") throw new Error(`Finish ${card.mission.missionId}: ${result.kind}`);
        }
        if (after !== "P01") {
          const { snapshot } = await repo.load();
          const closed = await repo.updateProfile(snapshot.revision, current => {
            current.story.choices[`state:${prefix}-D`] = "skipped";
            return true;
          });
          if (closed.kind !== "saved") throw new Error(`Close ${prefix}-D: ${closed.kind}`);
          const arrival = await repo.arriveChapter(`invite:${after}`);
          if (arrival.kind !== "saved") throw new Error(`Arrive ${after}: ${arrival.kind}`);
        }
      }
      const { snapshot } = await repo.load();
      const saved = await repo.updateProfile(snapshot.revision, current => {
        for (const id of ["K-A", ...current.story.eventIds]) {
          if (id.startsWith("K-") || id.startsWith("S-") || id.startsWith("Q-")) current.story.choices[`state:${id}`] = "skipped";
        }
        return true;
      });
      if (saved.kind !== "saved") throw new Error(`Prerequisite scene save: ${saved.kind}`);
      return saved.snapshot.career.pendingInvitationId;
    } finally { repo.close(); }
  });
  assert.equal(seeded, "invite:P01");
  const button = name => page.getByRole("button", { name, exact: true });
  await page.reload();
  await button("Продолжить смену").click();
  await button("Принять приглашение").click();
  await button("Пропустить сцену").click();
  await button("На старт").click();
  await page.waitForFunction(() => window.__gameDebug?.seasonDrivingState()?.phase === "running");
  await page.getByText(/Мост закрыт.*по набережной/).waitFor();
  if (process.env.SPB_SHOT) {
    await page.screenshot({ path: process.env.SPB_SHOT });
  }
  await page.evaluate(async () => {
    const { SPB_ROADS: roads } = await import("/src/game/missions/content/spb/layout.ts");
    const { RaceLine } = await import("/src/game/race/rivals.ts");
    const points = [{ x: -112, z: -129 }, roads.depot.points[2], ...roads.bypass.points.slice(1), ...roads.quay.points.slice(1),
      ...roads.showBypass.points.slice(1), { x: -43.5, z: 134 }];
    const line = new RaceLine(points);
    const finish = line.stations.at(-1);
    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
    let segment = 0;
    window.__gameDebug.setSeasonPilot(({ car }) => {
      const station = line.project(car.pos, Math.max(0, segment - 1), Math.min(line.points.length - 2, segment + 2));
      segment = station.index;
      const goal = points.at(-1), distance = Math.hypot(car.pos.x - goal.x, car.pos.z - goal.z);
      const target = line.at(Math.min(finish, station.s + 3 + car.speed * 0.25));
      const yaw = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading;
      const error = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      const near = finish - station.s < 6;
      const max = near ? clamp(distance * 1.05, 0, 5) : Math.max(4.5, 12 - 13 * Math.abs(error));
      const hold = near && distance < 1.1;
      return {
        steer: hold ? 0 : -clamp(error * 2.8, -1, 1),
        throttle: hold ? 0 : clamp((max - car.speed) * 0.32, 0, 1),
        brake: hold ? 1 : clamp((car.speed - max) * 0.4, 0, 1),
        reverse: 0, handbrake: false, nitro: false,
      };
    });
  });
  if (simulateDisplay) await page.clock.runFor(60000);
  await page.getByText(/Оплата доставки/).waitFor({ timeout: 100000 });
  await page.reload();
  await button("Продолжить смену").click();
  await page.getByRole("heading", { name: "Два экземпляра", exact: true }).waitFor();
  console.log("Chromium: Q06 → P01, raised bridge HUD, real bypass drive, paid receipt and P02 after reload.");
} finally {
  await browser.close();
}
