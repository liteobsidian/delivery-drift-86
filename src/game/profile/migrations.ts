import { scaleMoney } from "../economy";
import { catalogCar, STARTER_CAR_ID } from "../garage/catalog";
import { CARS, UPGRADE_DEFS, UPGRADE_MAX } from "../config";
import { FACTORY_LOOK, readVehicleLooks } from "../vehicle-customization";
import { newOwnedCar, newProfile, type SeasonProfile } from "./model";

export const LEGACY_KEYS = {
  v2: "delivery-drift-86-save-v2",
  backup: "delivery-drift-86-save-v2-backup",
  v1: "delivery-drift-86-save-v1",
} as const;

export type LegacyKey = typeof LEGACY_KEYS[keyof typeof LEGACY_KEYS];
export type RawLegacy = Partial<Record<LegacyKey, string | null>>;
export interface LegacySource {
  id: string;
  key: LegacyKey;
  data: Record<string, unknown>;
  warnings: string[];
}

export type LegacyInspection =
  | { kind: "automatic"; source: LegacySource }
  | { kind: "recoverable"; sources: LegacySource[] }
  | { kind: "new" | "corrupt" | "unsupported" };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizedMoney(value: unknown, version: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return version === 1 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)) : scaleMoney(value);
}

function parseLegacyJSON(value: string | null): unknown {
  try { return value === null ? undefined : JSON.parse(value); }
  catch { return undefined; }
}

const recognizableFields = new Set(["economyVersion", "money", "ownedCars", "carId", "upgrades", "muted", "volume", "vehicleLooks"]);

function sourceFingerprint(raw: RawLegacy): string {
  const values = JSON.stringify(Object.values(LEGACY_KEYS).map(key => raw[key] ?? null));
  let hash = 2166136261;
  for (let i = 0; i < values.length; i++) hash = Math.imul(hash ^ values.charCodeAt(i), 16777619);
  return `${values.length}:${(hash >>> 0).toString(16)}`;
}

export function inspectLegacy(raw: RawLegacy): LegacyInspection {
  const { v2, v1, backup } = LEGACY_KEYS;
  const sources: LegacySource[] = [];
  const fingerprint = sourceFingerprint(raw);
  for (const key of [v2, backup, v1]) {
    const parsed = parseLegacyJSON(raw[key] ?? null);
    if (!record(parsed) || !Object.keys(parsed).some(field => recognizableFields.has(field))) continue;
    const version = parsed.economyVersion;
    if (version !== undefined && version !== 0 && version !== 1) {
      if (key === v2 || (key === v1 && raw[v2] == null && raw[backup] == null)) return { kind: "unsupported" };
      continue;
    }
    const money = normalizedMoney(parsed.money, version);
    const warnings = money === undefined ? ["invalidMoney"] : [];
    if (money === Number.MAX_SAFE_INTEGER) warnings.push("moneyCapped");
    else if (typeof parsed.money === "number" && !Number.isInteger(parsed.money)) warnings.push("fractionalMoney");
    const source = { id: `${key}:${fingerprint}`, key, data: parsed, warnings };
    if (money !== undefined && (key === v2 || (key === v1 && raw[v2] == null && raw[backup] == null))) {
      return { kind: "automatic", source };
    }
    sources.push(source);
  }
  sources.sort((a, b) => Number(a.warnings.includes("invalidMoney")) - Number(b.warnings.includes("invalidMoney")));
  if (sources.length) return { kind: "recoverable", sources };

  return { kind: [v2, v1, backup].some(key => raw[key] != null) ? "corrupt" : "new" };
}

// The previous season stored some wraps outside the garage. Read that field
// once, without reviving the minigame or overwriting a later factory selection.
export function garageLooks(profile: SeasonProfile): SeasonProfile["garage"]["looks"] {
  const looks = structuredClone(profile.garage.looks);
  if (!profile.garage.looksVersion && "legacy" in profile && record(profile.legacy)) {
    restorePaint(looks, profile.legacy.rewardPuzzle);
  }
  return looks;
}

function restorePaint(looks: SeasonProfile["garage"]["looks"], reward: unknown): void {
  if (!record(reward) || (looks.ae86 && looks.ae86.wrap !== "none")) return;
  const index = [1, 2, 3].findIndex(id => id === reward.paint);
  if (index >= 0 && typeof reward.fragments === "number" && reward.fragments >= [1, 3, 5][index]) {
    looks.ae86 = { ...FACTORY_LOOK, ...looks.ae86, wrap: `reward-${index + 1}` };
  }
}

export function migrateLegacy(source: LegacySource, profileId: string): SeasonProfile {
  const profile = newProfile(profileId);
  const data = source.data;
  const owned = Array.isArray(data.ownedCars) ? data.ownedCars : [data.carId];
  const upgrades = record(data.upgrades) ? data.upgrades : {};
  for (const id of ["ae86", ...owned]) {
    if (typeof id !== "string") continue;
    const entry = catalogCar(id);
    if (!entry || !CARS.some(car => car.id === id)) continue;
    const car = newOwnedCar(id === STARTER_CAR_ID ? "legacyTurbo" : "stock");
    const levels = upgrades[id];
    if (record(levels)) {
      for (const { key } of UPGRADE_DEFS) {
        const value = levels[key];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          car.tuning[key === "turbo" ? "legacyTurbo" : key] = Math.min(UPGRADE_MAX, Math.floor(value));
        }
      }
    }
    profile.garage.ownedById[entry.id] = car;
  }
  const carId = typeof data.carId === "string" ? catalogCar(data.carId)?.id : undefined;
  if (carId && owned.includes(carId) && profile.garage.ownedById[carId]) profile.garage.selectedCarId = carId;
  else if (!carId) profile.garage.selectedCarId = "ae86";
  profile.garage.looks = readVehicleLooks(record(data.vehicleLooks) ? data.vehicleLooks : {});
  restorePaint(profile.garage.looks, data.rewardPuzzle);
  profile.garage.looksVersion = 1;
  profile.settings.muted = data.muted === true;
  if (typeof data.volume === "number" && Number.isFinite(data.volume) && data.volume >= 0) {
    profile.settings.volume = Math.min(data.volume, 1);
  }
  profile.wallet = { legacyRub: normalizedMoney(data.money, data.economyVersion) ?? 0, earnedRub: 0 };
  return profile;
}
