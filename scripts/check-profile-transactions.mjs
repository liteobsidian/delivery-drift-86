import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  plugins: [{
    name: "profile-check-harness",
    configureServer(vite) {
      vite.middlewares.use("/profile-check", (_req, res) => {
        res.setHeader("Content-Type", "text/html");
        res.end("<!doctype html><title>Profile transaction check</title>");
      });
    },
  }],
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/profile-check`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const context = await browser.newContext();
  const first = await context.newPage();
  const second = await context.newPage();
  const open = async page => {
    await page.goto(url);
    await page.evaluate(async () => {
      const { ProfileRepository } = await import("/src/game/profile/repository.ts");
      window.repo = new ProfileRepository({ onWrite: tx => { if (window.abortWrite) tx.abort(); } });
      window.garage = await import("/src/game/garage/commands.ts");
      ({ settleAttempt: window.settle } = await import("/src/game/missions/settle.ts"));
      window.catalog = await import("/src/game/missions/content/registry.ts");
      window.vehicle = { carId: "vaz2107turbo", tune: {} };
      window.plan = window.catalog.compileRunPlan(window.catalog.getStoryCard("K02"), window.vehicle);
      window.result = attemptId => window.settle(window.plan, {
        attemptId, status: "completed", reason: "delivered", elapsedTicks: 1500,
        metrics: { cargoIntegrity: 0.9, showQuality: 0.8 },
        vehicle: { carId: "vaz2107turbo", hp: 60, maxHp: 100, bumperLost: true },
        violations: [],
      });
    });
  };
  await Promise.all([open(first), open(second)]);
  await first.evaluate(() => {
    localStorage.setItem("delivery-drift-86-save-v2", "{broken");
    localStorage.setItem("delivery-drift-86-save-v2-backup",
      '{"economyVersion":1,"money":76074,"ownedCars":["ae86"],"carId":"ae86"}');
    localStorage.setItem("delivery-drift-86-save-v1", '{"money":5000}');
  });
  const inspected = await first.evaluate(() => window.repo.load());
  assert.equal(inspected.kind, "recoverable");
  assert.equal(inspected.sources[0].key, "delivery-drift-86-save-v2-backup");
  assert.equal(await first.evaluate(() => window.repo.exportSnapshot()), undefined);
  const copies = await Promise.all([first, second].map(page => page.evaluate(
    key => window.repo.initializeFromLegacy(key), inspected.sources[0].id,
  )));
  assert.equal(copies[0].snapshot.profileId, copies[1].snapshot.profileId);
  assert.equal(copies[0].snapshot.wallet.legacyRub, 76074);

  const locked = await second.evaluate(() => window.repo.beginAttempt(window.plan));
  assert.deepEqual(locked, { kind: "locked", reason: "prerequisite", requiredId: "K01" });
  assert.equal((await first.evaluate(async () => {
    const { snapshot } = await window.repo.load();
    return window.repo.updateProfile(snapshot.revision, profile => {
      profile.career.completedMissionIds = ["K01"];
      return true;
    });
  })).kind, "saved");
  const attempts = await Promise.all([first, second].map(page => page.evaluate(() => window.repo.beginAttempt(window.plan))));
  assert.deepEqual(attempts.map(result => result.kind).sort(), ["activeAttempt", "started"]);
  const { attemptId } = attempts.find(result => result.kind === "started");
  const idleEdit = await first.evaluate(async () => {
    const { snapshot } = await window.repo.load();
    return window.repo.updateProfile(snapshot.revision, profile => {
      profile.wallet.earnedRub = 1;
      return true;
    }, snapshot.profileId, { requireIdle: true });
  });
  assert.equal(idleEdit.kind, "conflict");
  const sound = await first.evaluate(async id => {
    window.abortWrite = true;
    const failure = await window.repo.commitResult(window.result(id));
    window.abortWrite = false;
    return { failure, envelope: await window.repo.exportSnapshot() };
  }, attemptId);
  assert.equal(sound.failure.kind, "unavailable");
  assert.equal(sound.envelope.profile.wallet.earnedRub, 0);
  assert.equal(sound.envelope.profile.garage.ownedById.vaz2107turbo.body.hp, 100);
  assert.equal(sound.envelope.rewardClaims.length, 0);
  assert.equal(sound.envelope.attempts[0].state, "active");

  const results = await Promise.all([first, second].map(page => page.evaluate(id => window.repo.commitResult(window.result(id)), attemptId)));
  assert.deepEqual(results.map(result => result.kind).sort(), ["alreadyCommitted", "committed"]);
  assert.deepEqual(results[0].receipt, results[1].receipt);
  assert.equal(results[0].receipt.walletDelta, 12280);
  const conflict = await second.evaluate(id => window.repo.commitResult({ ...window.result(id), elapsedTicks: 1 }), attemptId);
  assert.equal(conflict.kind, "attemptConflict");
  await open(second);
  const restored = await second.evaluate(() => window.repo.latestReceipt());
  assert.deepEqual(restored, results[0].receipt);
  const repeat = await second.evaluate(async () => {
    const replay = window.catalog.compileRunPlan(window.catalog.getStoryCard("K02", "archive"), window.vehicle);
    const next = await window.repo.beginAttempt(replay);
    return window.repo.commitResult(window.settle(replay, window.result(next.attemptId)));
  });
  assert.equal(repeat.receipt.walletDelta, 0);
  assert.equal(repeat.receipt.zeroReason, "unpaidLaunch");

  const restoredStage = await second.evaluate(async () => {
    const { snapshot } = await window.repo.load();
    const { applyProfileStage } = await import("/src/game/staging-tools/profile-stage.ts");
    const saved = await window.repo.updateProfile(snapshot.revision, profile => applyProfileStage(profile, {
      stage: "K02", rub: snapshot.wallet.earnedRub + snapshot.wallet.legacyRub,
      cars: Object.keys(snapshot.garage.ownedById), selected: snapshot.garage.selectedCarId,
    }), snapshot.profileId, { requireIdle: true });
    const retry = await window.repo.beginAttempt(window.plan);
    const committed = await window.repo.commitResult(window.result(retry.attemptId));
    return { saved, committed };
  });
  assert.equal(restoredStage.saved.kind, "saved");
  assert.equal(restoredStage.committed.kind, "committed");
  assert.deepEqual(restoredStage.committed.snapshot.career.completedMissionIds, ["K01", "K02"]);
  assert.deepEqual(restoredStage.committed.snapshot.wallet, restoredStage.saved.snapshot.wallet);
  assert.equal(restoredStage.committed.receipt.zeroReason, "rewardClaimed");

  const repair = await second.evaluate(async () => {
    const { snapshot } = await window.repo.load();
    const carId = "vaz2107turbo";
    return window.garage.repairCar({ ...window.garage.quoteRepair(snapshot, carId, "full"), kind: "full", carId, commandId: "repair" });
  });
  const repairs = await Promise.all([first, second].map(page => page.evaluate(cmd => window.repo.applyGarage(cmd), repair)));
  assert.deepEqual(repairs.map(result => result.kind).sort(), ["alreadyCommitted", "committed"]);
  assert.equal(repairs[0].receipt.walletDelta, -1000);
  assert.equal(repairs[0].snapshot.wallet.legacyRub, 75074);
  const restoredBody = await second.evaluate(async () => (await window.repo.load()).snapshot.garage.ownedById.vaz2107turbo.body);
  assert.equal(restoredBody.hp, 100);
  assert.equal(restoredBody.bumperLost, false);

  const prePurchase = await first.evaluate(async () => {
    const { snapshot } = await window.repo.load();
    const carId = "silvia";
    return window.garage.buyCar({ ...window.garage.quotePurchase(snapshot, carId), carId, commandId: "purchase" });
  });
  const purchases = await Promise.all([first, second].map((page, i) => page.evaluate(
    command => window.repo.applyGarage(command), { ...prePurchase, commandId: `buy-${i}` },
  )));
  assert.deepEqual(purchases.map(result => result.kind).sort(), ["committed", "revisionConflict"]);
  const finalEnvelope = await first.evaluate(() => window.repo.exportSnapshot());
  assert.equal(finalEnvelope.garageOperations.length, 2);
  assert.equal(finalEnvelope.profile.wallet.legacyRub, 23074);
  assert.deepEqual(finalEnvelope.profile.career.completedMissionIds, ["K01", "K02"]);
  assert.equal(finalEnvelope.rewardClaims.length, 1);
  assert.equal(await second.evaluate(() => localStorage.getItem("delivery-drift-86-save-v2")), "{broken");

  const target = await browser.newPage();
  await open(target);
  assert.equal((await target.evaluate(envelope => window.repo.importSnapshot(envelope), finalEnvelope)).kind, "saved");
  const foreign = { ...finalEnvelope, profile: { ...finalEnvelope.profile, profileId: "foreign" }, attempts: [], offers: [] };
  assert.equal((await target.evaluate(envelope => window.repo.importSnapshot(envelope), foreign)).kind, "conflict");
  assert.deepEqual((await target.evaluate(() => window.repo.exportSnapshot())).attempts, finalEnvelope.attempts);
  const renamedPilot = await target.evaluate(async () => {
    const card = window.catalog.getStoryCard("K03");
    const plan = window.catalog.compileRunPlan(card, window.vehicle);
    const started = await window.repo.beginAttempt(plan);
    const active = await window.repo.beginAttempt(plan);
    const wrongAlias = await window.repo.beginAttempt({ ...plan, rules: { ...plan.rules, rival: "Ржавый" } },
      { replaceAttemptId: started.attemptId });
    const resumed = await window.repo.beginAttempt(active.plan, { replaceAttemptId: active.attemptId });
    const { appendCompetitionReport } = await import("/src/game/race/competition-report.ts");
    const report = document.createElement("section");
    const pose = { x: 0, y: 0, z: 0, heading: 0 };
    appendCompetitionReport(report, {
      family: "sprint",
      metrics: { rivalName: "Кирилл", replay: [{ label: "Фотофиниш · Кирилл",
        frames: [{ tick: 0, player: pose, rival: pose }] }] },
    });
    return { started, active, wrongAlias, resumed, report: report.textContent };
  });
  assert.equal(renamedPilot.started.plan.rules.rival, "Костян");
  assert.equal(renamedPilot.active.plan.rules.rival, "Кирилл");
  assert.equal(renamedPilot.wrongAlias.kind, "invalid");
  assert.equal(renamedPilot.resumed.kind, "started");
  assert.equal(renamedPilot.resumed.plan.rules.rival, "Костян");
  assert.match(renamedPilot.report, /Фотофиниш · Костян/);
  assert.match(renamedPilot.report, /Жёлтый · Костян/);
  assert.doesNotMatch(renamedPilot.report, /Кирилл/);
  const offerContext = await browser.newContext();
  const offerPages = [await offerContext.newPage(), await offerContext.newPage()];
  await Promise.all(offerPages.map(open));
  const [offerFirst, offerSecond] = offerPages;
  await offerFirst.evaluate(() => window.repo.createProfile());
  const newProfile = await offerFirst.evaluate(() => window.repo.openFreeBoard("krasnodar"));
  assert.deepEqual(newProfile.offers, []);
  assert.equal(newProfile.snapshot.garage.selectedCarId, "vaz2107turbo");
  const k01 = await offerFirst.evaluate(async () => {
    const card = window.catalog.getStoryCard("K01");
    const plan = window.catalog.compileRunPlan(card, window.vehicle);
    const assisted = window.catalog.compileRunPlan(card, window.vehicle, "navigation");
    const available = () => window.repo.availableAssistance(card.mission, "story");
    const fail = async () => {
      const started = await window.repo.beginAttempt(plan);
      return window.repo.commitResult(window.settle(plan, { ...window.result(started.attemptId),
        status: "failed", reason: "timeout", metrics: {} }));
    };
    const lockedAtZero = await window.repo.beginAttempt(assisted);
    const abandoned = await window.repo.beginAttempt(plan);
    await window.repo.abandonAttempt(abandoned.attemptId);
    await fail();
    await fail();
    const availableAtTwo = await available();
    const lockedAtTwo = await window.repo.beginAttempt(assisted);
    await fail();
    const availableAtThree = await available();
    const started = await window.repo.beginAttempt(assisted);
    const retry = await window.repo.beginAttempt(assisted, { replaceAttemptId: started.attemptId });
    const envelope = await window.repo.exportSnapshot();
    const reusedAid = envelope.attempts.find(row => row.attemptId === retry.attemptId)?.plan.assistance;
    const committed = await window.repo.commitResult(window.settle(assisted, { ...window.result(retry.attemptId),
      metrics: { cargoIntegrity: 1 } }));
    return { committed, availableAtTwo, availableAtThree, lockedAtZero, lockedAtTwo, reusedAid };
  });
  assert.equal(k01.lockedAtZero.kind, "invalid");
  assert.equal(k01.lockedAtTwo.kind, "invalid");
  assert.equal(k01.availableAtTwo, undefined);
  assert.equal(k01.availableAtThree, "navigation");
  assert.equal(k01.reusedAid, "navigation");
  assert.equal(k01.committed.receipt.walletDelta, 11200);
  assert.equal(k01.committed.kind, "committed");
  const assistedEntry = await offerSecond.evaluate(() => window.repo.latestResult("K01"));
  assert.equal(assistedEntry.result.assistance, "navigation");
  const archive = await offerSecond.evaluate(async () => {
    const card = window.catalog.getStoryCard("K01", "archive");
    const plan = window.catalog.compileRunPlan(card, window.vehicle);
    const started = await window.repo.beginAttempt(plan);
    return window.repo.commitResult(window.settle(plan, { ...window.result(started.attemptId),
      metrics: { cargoIntegrity: 1 } }));
  });
  assert.equal(archive.receipt.walletDelta, 0);
  assert.equal(Object.keys(archive.snapshot.records).length, 2);
  const board = await offerFirst.evaluate(() => window.repo.openFreeBoard("krasnodar"));
  assert.deepEqual(board.offers.map(offer => offer.templateId), ["FW-K-OA", "FW-K-FA"]);
  assert.notEqual(board.offers[0].offerId, board.offers[1].offerId);
  assert.notEqual(board.offers[0].rewardKey, board.offers[1].rewardKey);
  const cityClosed = await offerFirst.evaluate(() => window.repo.ensureOffers("sochi"));
  assert.deepEqual(cityClosed.offers, []);
  const [ordinary, fragile] = board.offers;
  const accepted = await Promise.all(offerPages.map(page => page.evaluate(
    ({ offerId, revision }) => window.repo.acceptOffer(offerId, revision),
    { offerId: ordinary.offerId, revision: board.snapshot.revision },
  )));
  assert.deepEqual(accepted.map(result => result.kind), ["accepted", "accepted"]);
  assert.deepEqual(accepted[0], accepted[1]);
  assert.equal(accepted[0].snapshot.revision, board.snapshot.revision + 1);
  assert.equal((await offerSecond.evaluate(({ offerId, revision }) => window.repo.acceptOffer(offerId, revision),
    { offerId: fragile.offerId, revision: board.snapshot.revision })).kind, "conflict");
  await open(offerSecond);
  const reloaded = await offerSecond.evaluate(() => window.repo.openFreeBoard("krasnodar"));
  assert.equal(reloaded.offers[0].offerId, ordinary.offerId);
  assert.equal(reloaded.offers[0].state, "accepted");

  const startOffer = (page, offer) => page.evaluate(value => {
    window.offerPlan = window.catalog.compileRunPlan(window.catalog.getOfferCard(value), window.vehicle);
    return window.repo.beginAttempt(window.offerPlan);
  }, offer);
  const [left, right] = await Promise.all(offerPages.map(page => startOffer(page, ordinary)));
  assert.deepEqual([left.kind, right.kind].sort(), ["activeAttempt", "started"]);
  const started = (left.kind === "started" ? left : right).attemptId;
  const savedFailure = await offerSecond.evaluate(id => window.repo.commitResult(window.settle(window.offerPlan, {
    ...window.result(id), status: "failed", reason: "timeout", metrics: {},
  })), started);
  assert.equal(savedFailure.receipt.walletDelta, 0);
  assert.equal((await offerFirst.evaluate(() => window.repo.openFreeBoard("krasnodar"))).offers[0].offerId, ordinary.offerId);
  const retryOffer = await startOffer(offerFirst, ordinary);
  const [paidOrdinary, reusedOrdinary] = await Promise.all(offerPages.map(page => page.evaluate(id =>
    window.repo.commitResult(window.settle(window.offerPlan, { ...window.result(id), metrics: { cargoIntegrity: 1 } })),
  retryOffer.attemptId)));
  assert.deepEqual([paidOrdinary.kind, reusedOrdinary.kind].sort(), ["alreadyCommitted", "committed"]);
  assert.deepEqual(paidOrdinary.receipt, reusedOrdinary.receipt);
  assert.equal(paidOrdinary.receipt.walletDelta, 11200);
  assert.equal((await startOffer(offerFirst, ordinary)).kind, "invalid");
  const newBoard = await offerFirst.evaluate(() => window.repo.ensureOffers("krasnodar"));
  assert.notEqual(newBoard.offers[0].offerId, ordinary.offerId);
  const acceptedFragile = await offerSecond.evaluate(({ offerId, revision }) => window.repo.acceptOffer(offerId, revision),
    { offerId: fragile.offerId, revision: newBoard.snapshot.revision });
  assert.equal(acceptedFragile.kind, "accepted");
  const secondWork = await startOffer(offerSecond, fragile);
  const paidFragile = await offerSecond.evaluate(id => window.repo.commitResult(window.settle(window.offerPlan, {
    ...window.result(id), metrics: { cargoIntegrity: 1 },
  })), secondWork.attemptId);
  assert.equal(paidFragile.receipt.walletDelta, 11200);
  assert.notEqual(paidFragile.receipt.attemptId, paidOrdinary.receipt.attemptId);
  assert.deepEqual(paidFragile.snapshot.career.completedMissionIds, ["K01"]);
  assert.deepEqual((await offerSecond.evaluate(() => window.repo.latestReceipt())), paidFragile.receipt);
  const revised = await offerFirst.evaluate(async () => {
    const { snapshot } = await window.repo.load();
    await window.repo.updateProfile(snapshot.revision, profile => {
      profile.career.completedMissionIds = ["K01", "K02", "K03", "K04"];
      return true;
    });
    const card = window.catalog.getStoryCard("K05");
    const plan = window.catalog.compileRunPlan(card, window.vehicle);
    const original = await window.repo.beginAttempt(plan);
    const { openProfileDatabase, inTransaction, request } = await import("/src/game/profile/database.ts");
    const db = await openProfileDatabase(indexedDB);
    try {
      await inTransaction(db, ["attempts"], "readwrite", async tx => {
        const store = tx.objectStore("attempts");
        const key = [original.snapshot.profileId, original.attemptId];
        const row = await request(store.get(key));
        await request(store.put({ ...row, plan: { ...row.plan, routeVersion: plan.routeVersion - 1 } }, key));
      });
    } finally { db.close(); }
    const blocked = await window.repo.beginAttempt(plan);
    const recovered = await window.repo.beginAttempt(plan, { replaceAttemptId: original.attemptId });
    const envelope = await window.repo.exportSnapshot();
    const old = envelope.attempts.find(row => row.attemptId === original.attemptId);
    return { previous: old.state, active: (await window.repo.getActiveAttempt()).attemptId,
      version: recovered.plan.routeVersion, recovered: recovered.attemptId, blocked: blocked.kind };
  });
  assert.equal(revised.previous, "abandoned");
  assert.equal(revised.blocked, "activeAttempt");
  assert.equal(revised.version, 2);
  assert.equal(revised.active, revised.recovered);
  await offerContext.close();

  const driver = await browser.newPage();
  await open(driver);
  const rescue = await driver.evaluate(async () => {
    const { repo, catalog, vehicle, garage, result, settle } = window;
    await repo.createProfile();
    const { snapshot } = await repo.load();
    await repo.updateProfile(snapshot.revision, profile => {
      profile.wallet.earnedRub = profile.wallet.legacyRub = 0;
      return true;
    });
    const job = catalog.compileRunPlan(catalog.getStoryCard("K01"), vehicle);
    const rental = catalog.compileRunPlan(catalog.rentalCard(), { ...vehicle, tune: { engine: 3 } });
    const start = await repo.beginAttempt(job);
    const wreck = id => settle(job, { ...result(id), status: "failed", reason: "wrecked",
      vehicle: { ...result(id).vehicle, hp: 0, wrecked: true } });
    const crash = await repo.commitResult(wreck(start.attemptId));
    const repair = (profile, kind) => repo.applyGarage(garage.repairCar({
      ...garage.quoteRepair(profile, vehicle.carId, kind), carId: vehicle.carId, commandId: kind, kind,
    }));
    const blocked = await repo.beginAttempt(job);
    const free = await repair(crash.snapshot, "minimum");
    const tampered = await repo.beginAttempt({ ...rental, vehicle: { ...vehicle, tune: { tires: 3 } } });
    const failed = await repo.beginAttempt(rental);
    const loss = await repo.commitResult(settle(rental, wreck(failed.attemptId)));
    const loan = await repo.beginAttempt(rental);
    const active = await repo.getActiveAttempt();
    const resumed = await repo.beginAttempt(active.plan, { replaceAttemptId: active.attemptId });
    const delivery = settle(rental, result(resumed.attemptId));
    const payout = await repo.commitResult(delivery);
    const duplicate = await repo.commitResult(delivery);
    const enough = await repo.beginAttempt(rental);
    const fixed = await repair(payout.snapshot, "full");
    const restart = await repo.beginAttempt(job);
    return { blocked: blocked.kind, free: free.kind, tampered: tampered.kind, loss: loss.receipt.walletDelta,
      full: loan.body.hp, tune: loan.plan.vehicle.tune, recovered: active.card.launch, original: crash.snapshot.garage,
      garage: payout.snapshot.garage, career: payout.snapshot.career.completedMissionIds, payout: payout.receipt.walletDelta,
      duplicate: duplicate.kind, enough: enough.kind, repair: fixed.receipt.walletDelta, restart: restart.body.hp };
  });
  assert.deepEqual(rescue.garage, rescue.original);
  assert.deepEqual(rescue, { blocked: "wrecked", free: "preparationNotNeeded", tampered: "invalid", loss: 0,
    full: 100, tune: {}, recovered: "rental", original: rescue.original, garage: rescue.original,
    career: [], payout: 2500, duplicate: "alreadyCommitted", enough: "rentalUnavailable", repair: -2500, restart: 100 });
  await driver.close();
  console.log("Profile transactions verified in two Chromium tabs");
} finally {
  await browser.close();
  await server.close();
}
