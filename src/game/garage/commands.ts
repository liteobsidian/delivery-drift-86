import { balance, intactBody, newOwnedCar, spend, type BodyState, type SeasonProfile, type UpgradeGroup } from "../profile/model";
import { catalogCar, CATALOG_VERSION, PART_PRICES } from "./catalog";

export type RepairKind = "full" | "minimum";
export type GarageRejection = "unknownCar" | "alreadyOwned" | "predecessorRequired" | "insufficientFunds"
  | "notOwned" | "maxLevel" | "bodyIntact" | "preparationNotNeeded" | "invalidCommand"
  | "commandConflict" | "revisionConflict" | "quoteChanged" | "activeAttempt" | "unavailable";

interface CommandBase {
  commandId: string;
  expectedRevision: number;
  expectedProfileId?: string;
  carId: string;
}
interface PriceCommand extends CommandBase {
  priceRub: number;
  catalogVersion: number;
}

export type GarageCommand =
  | (PriceCommand & { type: "buyCar" })
  | (CommandBase & { type: "selectCar" })
  | (PriceCommand & { type: "buyUpgrade"; group: UpgradeGroup })
  | (PriceCommand & { type: "repairCar"; kind: RepairKind });

export interface GarageReceipt {
  commandId: string;
  carId: string;
  applied: GarageCommand["type"];
  walletDelta: number;
  revision: number;
}

function quote(profile: SeasonProfile, priceRub: number, restriction: GarageRejection | null) {
  const balanceRub = balance(profile.wallet);
  const missingRub = Math.max(0, priceRub - balanceRub);
  return {
    priceRub, balanceRub, missingRub, catalogVersion: CATALOG_VERSION,
    expectedRevision: profile.revision, expectedProfileId: profile.profileId,
    reason: restriction ?? (missingRub > 0 ? "insufficientFunds" : null),
  } as const;
}

export function quotePurchase(profile: SeasonProfile, targetId: string) {
  const car = catalogCar(targetId);
  const requiredCarId = car?.requiredCarId ?? null;
  const ownsPredecessor = !requiredCarId || Boolean(profile.garage.ownedById[requiredCarId]);
  let restriction: GarageRejection | null = null;
  if (!car) restriction = "unknownCar";
  else if (profile.garage.ownedById[car.id]) restriction = "alreadyOwned";
  else if (!ownsPredecessor) restriction = "predecessorRequired";
  return { ...quote(profile, car?.priceRub ?? 0, restriction), requiredCarId, ownsPredecessor };
}

export function quoteUpgrade(profile: SeasonProfile, carId: string, group: UpgradeGroup) {
  const car = catalogCar(carId);
  const owned = car && profile.garage.ownedById[car.id];
  const level = owned?.tuning[group] ?? 0;
  const restriction = !owned ? "notOwned" : level >= PART_PRICES.length ? "maxLevel" : null;
  return { ...quote(profile, PART_PRICES[level] ?? 0, restriction), level };
}

export function isWrecked(body: BodyState | undefined): boolean {
  return !!body && (body.wrecked || body.hp <= 0);
}

export function needsRental(profile: SeasonProfile): boolean {
  const { selectedCarId, ownedById } = profile.garage;
  return isWrecked(ownedById[selectedCarId]?.body) && quoteRepair(profile, selectedCarId, "full").missingRub > 0;
}

export function quoteRepair(profile: SeasonProfile, carId: string, kind: RepairKind) {
  const car = catalogCar(carId);
  const body = car && profile.garage.ownedById[car.id]?.body;
  const damage = 100 - (body?.hp ?? 100);
  const damagedParts = body && (body.wrecked || body.bumperLost || body.wheelLost || body.spoilerLost);
  let restriction: GarageRejection | null = null;
  if (!body) restriction = "notOwned";
  else if (kind === "minimum" && (isWrecked(body) || body.hp >= 65)) restriction = "preparationNotNeeded";
  else if (kind === "full" && damage === 0 && !damagedParts) restriction = "bodyIntact";
  const priceRub = kind === "full" ? Math.round(damage * (car?.repairRateRub ?? 0)) : 0;
  return quote(profile, priceRub, restriction);
}

export const buyCar = (command: PriceCommand): GarageCommand => ({ ...command, type: "buyCar" });
export const selectCar = (command: CommandBase): GarageCommand => ({ ...command, type: "selectCar" });
export const buyUpgrade = (command: PriceCommand & { group: UpgradeGroup }): GarageCommand => ({ ...command, type: "buyUpgrade" });
export const repairCar = (command: PriceCommand & { kind: RepairKind }): GarageCommand => ({ ...command, type: "repairCar" });

/** Validate and apply to a transaction-owned copy of the profile. */
export function applyGarageCommand(profile: SeasonProfile, command: GarageCommand): GarageReceipt | GarageRejection {
  if (!command.commandId) return "invalidCommand";
  if (command.expectedRevision !== profile.revision || (command.expectedProfileId && command.expectedProfileId !== profile.profileId)) {
    return "revisionConflict";
  }
  const entry = catalogCar(command.carId);
  if (!entry) return "unknownCar";
  const owned = profile.garage.ownedById[entry.id];
  if (!owned && command.type !== "buyCar") return "notOwned";

  let priceRub = 0;
  if (command.type !== "selectCar") {
    const current = command.type === "buyCar" ? quotePurchase(profile, entry.id)
      : command.type === "buyUpgrade" ? quoteUpgrade(profile, entry.id, command.group)
        : quoteRepair(profile, entry.id, command.kind);
    if (command.catalogVersion !== current.catalogVersion || command.priceRub !== current.priceRub) return "quoteChanged";
    if (current.reason) return current.reason;
    priceRub = current.priceRub;
  }

  if (command.type === "buyCar") profile.garage.ownedById[entry.id] = newOwnedCar();
  if (command.type === "selectCar" || command.type === "buyCar") profile.garage.selectedCarId = entry.id;
  if (owned && command.type === "buyUpgrade") owned.tuning[command.group]++;
  if (owned && command.type === "repairCar") owned.body = {
    ...intactBody(), hp: command.kind === "minimum" ? 65 : 100,
  };
  spend(profile.wallet, priceRub);
  profile.revision++;
  return { commandId: command.commandId, carId: entry.id, applied: command.type, walletDelta: -priceRub || 0, revision: profile.revision };
}
