import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

export async function verifyReloads(artifactDir, ids) {
  const cases = [];
  for (const id of ids) {
    const source = JSON.parse(await readFile(resolve(artifactDir, `${id}-stock-keyboard.json`), "utf8"));
    assert.equal(source.passed, true, id);
    assert.equal(source.negative?.repeat.passed, true, id);
    cases.push({ id, sha: source.sha, dirtyWorktree: source.dirtyWorktree, runId: source.runId,
      result: source.result, repeat: source.negative.repeat.result });
  }
  const server = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, plugins: [{
    name: "qa02-reload-fixture",
    configureServer(dev) {
      dev.middlewares.use("/qa02-reload", (_req, response) => {
        response.setHeader("Content-Type", "text/html");
        response.end("<!doctype html><title>QA-02 IndexedDB reload</title>");
      });
    },
  }] });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/qa02-reload`);
    for (const evidence of cases) {
      const confirmed = await page.evaluate(async ({ id, result }) => {
        const { ProfileRepository } = await import("/src/game/profile/repository.ts");
        const { getStoryCard, compileRunPlan } = await import("/src/game/missions/content/registry.ts");
        const { applyStoryCommand } = await import("/src/game/story/commands.ts");
        const repo = new ProfileRepository();
        try {
          const loaded = await repo.load();
          const ready = loaded.kind === "new" ? await repo.createProfile() : loaded;
          if (ready.kind !== "ready") throw new Error(`Open ${id}: ${ready.kind}`);
          if (ready.snapshot.career.pendingInvitationId) {
            const prior = ready.snapshot.career.completedMissionIds.at(-1);
            if (!prior) throw new Error(`Missing previous chapter before ${id}`);
            const sceneId = `${prior[0]}-D`;
            const closed = await repo.updateProfile(ready.snapshot.revision, copy => applyStoryCommand(copy, {
              sceneId, kind: "exit", state: "skipped", sceneVersion: 1, opId: crypto.randomUUID(),
            }));
            if (closed.kind !== "saved") throw new Error(`Close ${sceneId}: ${closed.kind}`);
            const arrival = await repo.arriveChapter(ready.snapshot.career.pendingInvitationId);
            if (arrival.kind !== "saved") throw new Error(`Arrive ${id}: ${arrival.kind}`);
          }
          const card = getStoryCard(id);
          const plan = compileRunPlan(card, { carId: result.vehicle.carId, tune: {} });
          const start = await repo.beginAttempt(plan);
          if (start.kind !== "started") throw new Error(`Start ${id}: ${start.kind}`);
          const stored = { ...result, attemptId: start.attemptId };
          const committed = await repo.commitResult(stored);
          if (committed.kind !== "committed") throw new Error(`Commit ${id}: ${committed.kind}`);
          return { stored, receipt: committed.receipt, profileId: committed.snapshot.profileId,
            balance: committed.snapshot.wallet.legacyRub + committed.snapshot.wallet.earnedRub };
        } finally { repo.close(); }
      }, evidence);
      await page.reload();
      const reload = await page.evaluate(async ({ id, repeat, confirmed }) => {
        const { ProfileRepository } = await import("/src/game/profile/repository.ts");
        const { getStoryCard, compileRunPlan } = await import("/src/game/missions/content/registry.ts");
        const repo = new ProfileRepository();
        try {
          const { snapshot } = await repo.load();
          const sameProfile = snapshot.profileId === confirmed.profileId;
          const balance = snapshot.wallet.legacyRub + snapshot.wallet.earnedRub;
          const sameBalance = confirmed.balance === balance;
          const found = (await repo.listResults()).find(entry => entry.result.attemptId === confirmed.stored.attemptId);
          const sameResult = found?.result.elapsedTicks === confirmed.stored.elapsedTicks && found.result.status === confirmed.stored.status;
          const duplicate = await repo.commitResult(confirmed.stored);
          const plan = compileRunPlan(getStoryCard(id, "archive"), { carId: repeat.vehicle.carId, tune: {} });
          const start = await repo.beginAttempt(plan);
          if (start.kind !== "started") throw new Error(`Replay start ${id}: ${start.kind}`);
          const repeated = await repo.commitResult({ ...repeat, attemptId: start.attemptId });
          if (repeated.kind !== "committed") throw new Error(`Replay commit ${id}: ${repeated.kind}`);
          return { sameProfile, sameBalance, sameResult, duplicate: duplicate.kind, archiveWalletDelta: repeated.receipt.walletDelta,
            missionCompleted: snapshot.career.completedMissionIds.includes(id),
            endingBalance: repeated.snapshot.wallet.legacyRub + repeated.snapshot.wallet.earnedRub,
            attemptId: found?.result.attemptId, walletDelta: found?.receipt.walletDelta };
        } finally { repo.close(); }
      }, { ...evidence, confirmed });
      const passed = reload.sameProfile && reload.sameBalance && reload.sameResult && reload.duplicate === "alreadyCommitted"
        && reload.archiveWalletDelta === 0 && reload.missionCompleted && reload.endingBalance === confirmed.balance;
      await writeFile(resolve(artifactDir, `${evidence.id}-reload.json`), JSON.stringify({ missionId: evidence.id, sha: evidence.sha, dirtyWorktree: evidence.dirtyWorktree, runId: evidence.runId,
        passed, chromium: browser.version(), ...reload }));
      assert.equal(passed, true, JSON.stringify(reload));
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}
