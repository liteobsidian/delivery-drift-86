/** Executed by Playwright in the same IndexedDB profile that finished all six chapters. */
export async function checkPostseason() {
  const { ProfileRepository } = await import("/src/game/profile/repository.ts");
  const { CAR_CATALOG, CATALOG_VERSION } = await import("/src/game/garage/catalog.ts");
  const { PUBLISHED_CONTENT, compileRunPlan, getOfferCard, getStoryCard } = await import("/src/game/missions/content/registry.ts");
  const { settleAttempt } = await import("/src/game/missions/settle.ts");
  const repo = new ProfileRepository();
  const cash = profile => profile.wallet.earnedRub + profile.wallet.legacyRub;
  const demand = (ok, message) => { if (!ok) throw new Error(message); };
  try {
    let { snapshot } = await repo.load();
    const opening = cash(snapshot);
    demand(opening === 771240 && snapshot.career.creditsCompleted, "Unexpected post-credits balance");
    const purchase = async car => {
      const command = { commandId: crypto.randomUUID(), type: "buyCar", carId: car.id, catalogVersion: CATALOG_VERSION,
        priceRub: car.priceRub, expectedRevision: snapshot.revision };
      const saved = await repo.applyGarage(command);
      demand(saved.kind === "committed" && saved.receipt.walletDelta === -car.priceRub, "Purchase " + car.id);
      const duplicate = await repo.applyGarage(command);
      demand(duplicate.kind === "alreadyCommitted" && duplicate.receipt.revision === saved.receipt.revision, "Duplicate " + car.id);
      snapshot = saved.snapshot;
    };
    for (const car of CAR_CATALOG.slice(1, 8)) await purchase(car);
    demand(cash(snapshot) === 114240, "First eight cars must cost 657000 RUB");
    let earned = 0, works = 0, rematches = 0;
    const templates = new Set(), payments = new Set();
    async function finish(card) {
      const plan = compileRunPlan(card, { carId: snapshot.garage.selectedCarId, tune: {} });
      const attempt = await repo.beginAttempt(plan);
      demand(attempt.kind === "started", "Start " + card.mission.missionId);
      const delivery = plan.family === "delivery";
      const result = settleAttempt(plan, { attemptId: attempt.attemptId, status: delivery ? "completed" : "won",
        reason: delivery ? "delivered" : "winner", elapsedTicks: 3300, metrics: { cargoIntegrity: 1 }, violations: [],
        vehicle: { carId: plan.vehicle.carId, maxHp: 100, hp: 100 } });
      const saved = await repo.commitResult(result);
      demand(saved.kind === "committed", "Commit " + card.mission.missionId);
      const duplicate = await repo.commitResult(result);
      demand(duplicate.kind === "alreadyCommitted" && duplicate.receipt.balanceAfter === saved.receipt.balanceAfter, "Double payment");
      snapshot = saved.snapshot;
      return saved.receipt.walletDelta;
    }
    for (const city of PUBLISHED_CONTENT) {
      const board = await repo.ensureOffers(city.cityId);
      demand(board.offers.length === 10, "Incomplete board " + city.cityId);
      for (const offer of board.offers) {
        const accepted = await repo.acceptOffer(offer.offerId, snapshot.revision);
        demand(accepted.kind === "accepted", "Accept " + offer.templateId);
        const card = getOfferCard(accepted.offer);
        const delta = await finish(card);
        demand(delta > 0 && !templates.has(offer.templateId) && !payments.has(offer.rewardKey), "Offer receipt " + offer.templateId);
        templates.add(offer.templateId);
        payments.add(offer.rewardKey);
        earned += delta;
        if (offer.launch === "free") works++;
        else rematches++;
      }
    }
    const archive = await finish(getStoryCard("T06", "archive"));
    demand(archive === 0, "Paid an archive replay");
    for (const car of CAR_CATALOG.slice(8)) await purchase(car);
    const loaded = await repo.load();
    demand(Object.keys(loaded.snapshot.garage.ownedById).length === 13, "Missing garage ownership");
    demand(cash(loaded.snapshot) === opening + earned - 1832000, "Final cash mismatched ledger");
    demand(works === 48 && rematches === 12 && loaded.snapshot.career.completedMissionIds.length === 36, "Wrong content counts");
    return { works, rematches, owned: 13, earned, balance: cash(loaded.snapshot) };
  } finally { repo.close(); }
}
