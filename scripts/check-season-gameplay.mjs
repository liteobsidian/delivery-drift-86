/** Public UI and persistence checks with a disposable browser profile. */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
import { graphicsArgs } from "./verification-graphics.mjs";

process.env.VITE_GAME_RELEASE = "season";
process.env.VITE_SEASON_FIXTURE = "0";
const server = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false } });
await server.listen();
const browser = await chromium.launch({ args: graphicsArgs });
try {
  const page = await browser.newPage({ viewport: { width: 740, height: 360 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const button = name => page.getByRole("button", { name, exact: true });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`);
  await button("Начать смену").waitFor();
  const actual = await page.evaluate(async () => {
    const { ProfileRepository } = await import("/src/game/profile/repository.ts");
    const { ProfileStore } = await import("/src/game/storage.ts");
    const { projectHome } = await import("/src/game/ui/models.ts");
    const { renderSeasonBrief, renderSeasonResult } = await import("/src/game/missions/season-view.ts");
    const { getStoryCard, compileRunPlan } = await import("/src/game/missions/content/registry.ts");
    const { appendCompetitionReport } = await import("/src/game/race/competition-report.ts");
    const { settleAttempt } = await import("/src/game/missions/settle.ts");
    const repository = new ProfileRepository();
    const { snapshot } = await repository.load();
    const store = new ProfileStore(repository, snapshot);
    store.profile.muted = true;
    if (await store.save() !== "saved") throw Error("Saving sound preference failed");
    const saved = (await repository.load()).snapshot;
    const root = document.createElement("div");
    const briefs = ["archive", "practice"].map((launch, i) => {
      renderSeasonBrief(root, getStoryCard(i ? "K05" : "K02", launch), false, "", { car: "2107" });
      return root.querySelector(".dispatch-stats").textContent;
    });
    const vehicle = { carId: saved.garage.selectedCarId, hp: 100, maxHp: 100 };
    const summary = (id, elapsedTicks, metrics, status) => {
      const plan = compileRunPlan(getStoryCard(id), { carId: vehicle.carId, tune: {} });
      const result = settleAttempt(plan, { attemptId: id, status, elapsedTicks, reason: "", metrics, vehicle, violations: [] });
      renderSeasonResult(root, result, { lines: result.lines, walletDelta: 0 }, 0, false, false, "", {});
      return root.querySelector("[data-season-result-summary]").textContent;
    };
    const report = document.createElement("div");
    const role = name => ({ role: name, score: 0, faults: [], contacts: [],
      perZone: [{ driftSeconds: .3, faults: ["straightened", "insufficient-drift"] }] });
    appendCompetitionReport(report, { family: "tandem", metrics: {
      tandem: [[{ player: role("chase"), rival: role("lead") }]],
    } });
    store.dispose();
    repository.close();
    return {
      roles: [...report.querySelectorAll("details li")].map(li => li.textContent),
      muted: saved.settings.muted, garageUnlocked: projectHome(saved).opensGarage,
      briefs, playerTime: summary("K03", 2040, { recordElapsedTicks: 1908 }, "won"),
      cargo: summary("K01", 1200, { cargoIntegrity: 0.849 }, "failed"),
    };
  });
  const failures = [];
  const check = (condition, name, value) => { if (!condition) failures.push(`${name} → ${value}`); };
  check(/0,65 с.+0,45 с/.test(actual.roles[0]), "Drift thresholds in chase", actual.roles[0]);
  check(/0,4 с.+0,7 с/.test(actual.roles[1]), "Drift thresholds in lead", actual.roles[1]);
  check(actual.muted && !actual.garageUnlocked, "Settings must not unlock a new garage", JSON.stringify(actual));
  for (const brief of actual.briefs) check(/без выплаты/i.test(brief), "Unpaid brief", brief);
  check(/31[,.]8/.test(actual.playerTime), "Adjusted player time", actual.playerTime);
  check(/84%/.test(actual.cargo), "Cargo below 85% threshold", actual.cargo);
  await page.reload();
  await button("Начать смену").waitFor();
  check(await button("Гараж").isDisabled(), "First delivery lock after reload", "unlocked");
  await page.evaluate(async () => {
    const { ProfileRepository } = await import("/src/game/profile/repository.ts");
    const repo = new ProfileRepository();
    const { snapshot } = await repo.load();
    const result = await repo.updateProfile(snapshot.revision, copy => {
      copy.wallet.earnedRub = 80000;
      copy.career.completedMissionIds = ["K01", "K02", "K03", "K04"];
      copy.story.choices["state:K-A"] = "skipped";
      return true;
    });
    repo.close();
    if (result.kind !== "saved") throw Error("Could not load club profile");
  });
  await page.reload();
  const colors = await page.locator("#ui-overlay").evaluate(node => {
    const css = getComputedStyle(node);
    return ["--dash-copper", "--dash-blue", "--dash-action"].map(k => css.getPropertyValue(k).trim());
  });
  check(colors[0] === "#ff955d" && colors[1] === "#70ebff" && /#ffbb7a.*#ff7b44/.test(colors[2]), "Approved palette", colors);
  await button("Телефон").click();
  check(!await button("Архив").count(), "Old phone archive removed", "archive");
  await page.keyboard.press("Escape");
  await button("Карьера").click();
  await page.keyboard.press("Escape");
  if (!(await button("Клуб").isVisible())) {
    check(false, "Escape from lobby career", "still open");
    await button("К смене").click();
  }
  await button("Клуб").click();
  const rows = page.locator("article.shift-item");
  const label = await rows.filter({ hasText: "Держи линию" }).locator(".shift-amount").innerText();
  const practice = await rows.filter({ hasText: "Практика" }).locator(".shift-amount").innerText();
  check(/60 с на проезд/.test(label), "Tandem role limit", label);
  check(/без выплаты/i.test(practice), "Practice reward", practice);
  const action = a => page.locator(`[data-a="${a}"]`).first();
  const back = async (control, screen) => {
    check(await control.locator("svg.instrument-icon path").count() === 1 && (await control.getAttribute("class"))?.includes("nav-back"), "Shared back control", screen);
    await control.click();
  };
  await back(button("К смене"), "club");
  await button("Настройки").click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const activeWorlds = await page.evaluate(() => window.__gameDebug.worldCacheSize());
  check(activeWorlds === 0, "Opening the mixer must not start a race renderer", activeWorlds);
  await page.evaluate(() => {
    for (const [key, value] of [["engineVolume", 42], ["storyVolume", 64]]) {
      const field = document.querySelector(`[data-season-pref="${key}"]`);
      field.value = value;
      field.dispatchEvent(new Event("change"));
    }
  });
  await page.waitForFunction(() => document.querySelector("[data-pref-status]").textContent);
  const track = page.locator('[data-season-pref="soundtrack"]');
  await track.selectOption("phonk");
  await page.getByText("Настройки сохранены.").waitFor();
  await back(action("back"), "settings");
  await page.reload();
  await button("Настройки").click();
  for (const [key, expected] of [["engineVolume", "42"], ["storyVolume", "64"]]) {
    const saved = await page.locator(`[data-season-pref="${key}"]`).inputValue();
    check(saved === expected, "Simultaneous audio edits " + key, saved);
  }
  check(await track.inputValue() === "phonk", "Soundtrack after reload", await track.inputValue());
  await back(action("back"), "settings (saved)");
  await button("Гараж").click();
  await action("school").click();
  await back(action("school-back"), "school");
  await action("cars").click();
  await action("inspect:350z").click();
  await page.keyboard.press("ArrowRight");
  check(await action("inspect:subaru").getAttribute("aria-pressed") === "true", "Arrow key inspects next model", "subaru");
  for (const [width, height] of [[1280,720], [740,360], [480,270]]) {
    await page.setViewportSize({ width, height });
    const scene = await page.locator("[data-showroom-stage]").boundingBox();
    check(scene.width >= width-1 && scene.height >= height-1, "Fullscreen garage", JSON.stringify(scene));
    const visible = await page.locator(".garage-specs > div").evaluateAll(items => items.every(item => {
      const r = item.getBoundingClientRect();
      return r.height >= 14 && item.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
    }));
    check(visible, "Visible performance stats", width);
  }
  await action("car-notes").click();
  check((await page.locator("#garage-car-notes").boundingBox()).height > 40, "Readable garage notes", "480");
  await action("garage-compare").click();
  await back(action("garage-test-back"), "comparison");
  check(await action("inspect:subaru").getAttribute("aria-pressed") === "true", "Comparison preserves car", "subaru");
  await action("test-drive").click();
  await action("tut-ok").click();
  await page.keyboard.press("Escape");
  await action("quit").click();
  check(await action("inspect:subaru").getAttribute("aria-pressed") === "true", "Test-drive returns to inspected car", "subaru");
  await action("inspect:ae86").click();
  await action("buy:ae86").click();
  await action("tune-car").click();
  await action("up:engine").click();
  await page.locator(".pit-readout small").filter({ hasText: "1 ИЗ 3" }).waitFor();
  await page.reload();
  await button("Гараж").click();
  check(/AE86/.test(await page.locator(".pit-car h2").innerText()), "Purchase persisted", "ae86");
  check(!await action("part:blueprints").count(), "No route to the previous career", "blueprints");
  const level = await page.locator(".pit-readout small").innerText();
  check(/1 ИЗ 3/.test(level), "Engine level persisted", level);
  const balance = await page.evaluate(async () => {
    const { ProfileRepository } = await import("/src/game/profile/repository.ts");
    const repo = new ProfileRepository();
    const { snapshot } = await repo.load();
    repo.close();
    return snapshot.wallet.earnedRub;
  });
  check(balance === 46000, "Purchase and upgrade charged once", balance);
  await action("cars").click();
  await back(action("back"), "roster");
  await page.keyboard.press("Escape");
  if (!(await button("Гараж").isVisible())) {
    check(false, "Escape from tuning", "still open");
    await back(action("back"), "garage");
  }
  assert.deepEqual([...errors, ...failures], []);
  console.log("Profile, audio, garage, purchases, navigation, unpaid launches and driving reports verified");
} finally {
  await browser.close();
  await server.close();
}
