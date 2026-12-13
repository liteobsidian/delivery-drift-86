import type { RaceResult, ReceiptLine } from "../missions/types";
import { catalogCar } from "../garage/catalog";
import { balance, type SeasonProfile } from "./model";

export interface ConfirmedReceipt {
  attemptId: string;
  lines: readonly ReceiptLine[];
  walletDelta: number;
  unpaidRub: number;
  revision: number;
  balanceBefore?: number;
  balanceAfter?: number;
  zeroReason?: "rewardClaimed" | "unpaidLaunch" | "notCompleted";
}

export function validMoneyLines(lines: readonly ReceiptLine[]): boolean {
  let total = 0;
  let costs = 0;
  for (const { kind, amount, source } of lines) {
    if (!source || !Number.isSafeInteger(amount)) return false;
    switch (kind) {
      case "base": case "service-tip": case "show-tip": case "club-prize":
        if (amount < 0) return false;
        total += amount;
        break;
      case "club-cover":
        if (amount !== 0) return false;
        break;
      case "fine":
        if (amount > 0) return false;
        costs -= amount;
        break;
      default:
        return false;
    }
  }
  return Number.isSafeInteger(total) && Number.isSafeInteger(costs);
}

/** Apply only to a copy owned by the result transaction. */
export function applySettlement(
  profile: SeasonProfile, result: RaceResult, rewardClaimed: boolean, ownedRun: boolean,
  options: { rental?: boolean; chapterCost?: { id: string; rub: number }; recordKey?: string } = {},
): ConfirmedReceipt | "invalid" | "notOwned" {
  if (!validMoneyLines(result.lines)) return "invalid";
  const car = catalogCar(result.vehicle.carId);
  const own = car && profile.garage.ownedById[car.id];
  if (ownedRun && !own) return "notOwned";
  const { hp, maxHp } = result.vehicle;
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0 || hp < 0 || hp > maxHp) return "invalid";

  const success = result.status === "completed" || result.status === "won";
  const zeroReason = rewardClaimed ? "rewardClaimed"
    : !options.rental && (!ownedRun || !result.rewardKey) ? "unpaidLaunch" : !success ? "notCompleted" : undefined;
  const lines = zeroReason ? [] : [...result.lines];
  const award = lines.filter(line => line.amount > 0).reduce((sum, line) => sum + line.amount, 0);
  const costs = lines.filter(line => line.amount < 0).reduce((sum, line) => sum - line.amount, 0);
  const previous = balance(profile.wallet);
  const unpaidRub = Math.max(0, costs - award - previous);
  let remainingWaiver = unpaidRub;
  for (let i = lines.length - 1; i >= 0 && remainingWaiver > 0; i--) {
    const line = lines[i];
    if (line.amount >= 0) continue;
    const waiver = Math.min(-line.amount, remainingWaiver);
    lines.push({ kind: "fine-waiver", source: line.source, amount: waiver });
    remainingWaiver -= waiver;
  }
  const paidFines = costs - unpaidRub;
  const chapterCost = options.chapterCost;
  const availableAfterFines = previous + award - paidFines;
  const paidChapterCost = chapterCost && !zeroReason ? Math.min(chapterCost.rub, availableAfterFines) : 0;
  if (chapterCost && paidChapterCost > 0) lines.push({ kind: "chapter-cost", source: chapterCost.id, amount: -paidChapterCost });
  const paidCosts = paidFines + paidChapterCost;
  const walletDelta = award - paidCosts;
  if (!Number.isSafeInteger(previous + walletDelta)) return "invalid";
  const legacySpent = Math.min(profile.wallet.legacyRub, paidCosts);
  profile.wallet.legacyRub -= legacySpent;
  profile.wallet.earnedRub += award - (paidCosts - legacySpent);

  if (ownedRun && own) {
    const hpPercent = hp / maxHp * 100;
    own.body = {
      ...own.body, hp: hpPercent,
      wrecked: result.vehicle.wrecked ?? (hpPercent <= 0 || own.body.wrecked),
      bumperLost: result.vehicle.bumperLost ?? own.body.bumperLost,
      spoilerLost: result.vehicle.spoilerLost ?? own.body.spoilerLost,
      wheelLost: result.vehicle.wheelLost ?? own.body.wheelLost,
    };
  }
  if (ownedRun && success && result.optionalSector) {
    const sector = result.optionalSector;
    const journal = profile.story.deliverySectors ??= {};
    const previousSector = journal[sector.id];
    if (!previousSector || sector.elapsedTicks < previousSector.elapsedTicks) journal[sector.id] = { ...sector };
  }
  if (ownedRun && success) {
    const key = options.recordKey ?? JSON.stringify([result.missionId, result.routeVersion, result.vehicle.carId]);
    const old = profile.records[key];
    const { score, recordElapsedTicks } = result.metrics;
    const value = Number.isFinite(score) ? score : undefined;
    const elapsedTicks = recordElapsedTicks !== undefined && Number.isFinite(recordElapsedTicks) && recordElapsedTicks >= 0
      ? recordElapsedTicks : result.elapsedTicks;
    if (!old || (value === undefined ? elapsedTicks < old.elapsedTicks : value > (old.score ?? -Infinity))) {
      profile.records[key] = { elapsedTicks, status: result.status, score: value };
    }
  }
  profile.revision++;
  return { attemptId: result.attemptId, lines, walletDelta, unpaidRub, revision: profile.revision, zeroReason,
    balanceBefore: previous, balanceAfter: previous + walletDelta };
}
