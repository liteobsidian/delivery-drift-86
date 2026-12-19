import { TICKS_PER_SECOND } from "./delivery";
import { showTipAmount } from "./show-tips";
import type { AttemptOutcome, RaceResult, ReceiptLine, RunPlan } from "./types";

export function hasReward(plan: Pick<RunPlan, "launch" | "rewardKey">): boolean {
  return plan.rewardKey !== undefined && (plan.launch === "story" || plan.launch === "free" || plan.launch === "rematch");
}

export function settleAttempt(plan: RunPlan, outcome: AttemptOutcome): RaceResult {
  const lines: ReceiptLine[] = [];
  const completed = outcome.status === (plan.family === "delivery" ? "completed" : "won");
  if (completed && plan.launch === "rental" && plan.family === "delivery") {
    lines.push({ kind: "base", source: "Заказ на подменной машине", amount: plan.rules.base });
  } else if (completed && hasReward(plan)) {
    if (plan.family === "delivery") {
      const { base } = plan.rules;
      const integrity = outcome.metrics.cargoIntegrity ?? 0;
      const score = outcome.metrics.showQuality ?? 0;
      const fines = outcome.violations.filter((violation) => (violation.fine ?? 0) > 0);
      lines.push({ kind: "base", source: plan.missionId, amount: Math.round(base * (0.6 + 0.4 * integrity)) });
      const service = Math.round(0.12 * base * integrity);
      if (!fines.length && service > 0) lines.push({ kind: "service-tip", source: plan.missionId, amount: service });
      const show = showTipAmount(base, score);
      if (show > 0 && !outcome.violations.some((violation) => violation.kind !== "penalty")) {
        lines.push({ kind: "show-tip", source: plan.rules.showZones.length === 1 ? plan.rules.showZones[0].payer : plan.missionId, amount: show });
      }
      for (const fine of fines) lines.push({ kind: "fine", source: fine.source, amount: -Math.round(fine.fine ?? 0) });
    } else {
      if (plan.rules.prize > 0) lines.push({ kind: "club-prize", source: plan.missionId, amount: plan.rules.prize });
      if (plan.launch === "story" && plan.rules.clubCover) lines.push({ kind: "club-cover", source: plan.rules.clubCover, amount: 0 });
    }
  }
  const rule = plan.family === "delivery" ? plan.rules.optionalSector : undefined;
  const record = outcome.metrics.optionalSector;
  const optionalSector = rule && record && completed && (plan.launch === "story" || plan.launch === "archive")
    && record.id === rule.id && Number.isFinite(record.elapsedTicks)
    && record.elapsedTicks > 0 && record.elapsedTicks <= rule.timeLimit * TICKS_PER_SECOND && record.elapsedTicks <= outcome.elapsedTicks
    && Number.isFinite(record.cargoIntegrity) && record.cargoIntegrity >= rule.minimumCargo && record.cargoIntegrity <= 1
    ? { id: rule.id, title: rule.title, elapsedTicks: record.elapsedTicks, cargoIntegrity: record.cargoIntegrity } : undefined;
  return {
    ...outcome, version: 1, missionId: plan.missionId, family: plan.family, routeVersion: plan.routeVersion, rulesVersion: plan.rulesVersion,
    rewardKey: plan.rewardKey, offerId: plan.offerId, lines, assistance: plan.assistance, rivalPace: plan.rivalPace,
    ...(optionalSector ? { optionalSector } : {}),
    progress: completed && plan.launch === "story" ? { missionCompleted: plan.missionId } : undefined,
  };
}
