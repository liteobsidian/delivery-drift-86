import { scaleMoney } from "../economy";
import { catalogCar, STARTER_CAR_ID } from "../garage/catalog";
import { legacyObject, mergeProfileData, parseLegacyJSON, weekKey } from "./legacy-data";
import { newOwnedCar, newProfile, type SeasonProfile } from "./model";

export const LEGACY_KEYS = {
  v2: "delivery-drift-86-save-v2",
  backup: "delivery-drift-86-save-v2-backup",
  v1: "delivery-drift-86-save-v1",
  records: "delivery-drift-86-records-v1",
  weekly: "delivery-drift-86-weekly-v1",
  event: "delivery-drift-86-weekly-event-v1",
} as const;

export type LegacyKey = typeof LEGACY_KEYS[keyof typeof LEGACY_KEYS];
export type RawLegacy = Partial<Record<LegacyKey, string | null>>;
export interface LegacySource {
  id: string;
  key: LegacyKey | "archives";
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

function archives(saved: Record<string, unknown>, raw: RawLegacy): Record<string, unknown> {
  const data = { ...saved };
  if (!record(data.records)) data.records = parseLegacyJSON(raw[LEGACY_KEYS.records] ?? null);
  if (!record(data.weeklyCompletions)) {
    const { week, completed } = legacyObject(parseLegacyJSON(raw[LEGACY_KEYS.weekly] ?? null));
    if (weekKey(week)) data.weeklyCompletions = { [week]: completed };
  }
  if (data.weeklyEventWeek !== null && !weekKey(data.weeklyEventWeek)) data.weeklyEventWeek = raw[LEGACY_KEYS.event];
  return data;
}

const recognizableFields = new Set([
  "economyVersion", "money", "ownedCars", "carId", "mapId", "upgrades", "deliveries", "records",
  "career", "muted", "volume", "stats", "bestEarn", "totalEarn", "driftBest", "unlockedAch",
  "seenTutorials", "lapSplits", "weeklyCompletions", "weeklyEventWeek", "rewardPuzzle", "blueprints",
  "vehicleLooks", "neva", "legacyMaps",
]);

function sourceFingerprint(raw: RawLegacy): string {
  const values = JSON.stringify(Object.values(LEGACY_KEYS).map(key => raw[key] ?? null));
  let hash = 2166136261;
  for (let i = 0; i < values.length; i++) hash = Math.imul(hash ^ values.charCodeAt(i), 16777619);
  return `${values.length}:${(hash >>> 0).toString(16)}`;
}

export function inspectLegacy(raw: RawLegacy): LegacyInspection {
  const { v2, v1, backup, records, weekly, event } = LEGACY_KEYS;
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
    const source = { id: `${key}:${fingerprint}`, key, data: archives(parsed, raw), warnings };
    if (money !== undefined && (key === v2 || (key === v1 && raw[v2] == null && raw[backup] == null))) {
      return { kind: "automatic", source };
    }
    sources.push(source);
  }
  sources.sort((a, b) => Number(a.warnings.includes("invalidMoney")) - Number(b.warnings.includes("invalidMoney")));
  if (sources.length) return { kind: "recoverable", sources };

  const archive = archives({}, raw);
  if (record(archive.records) || record(archive.weeklyCompletions) || weekKey(archive.weeklyEventWeek)) {
    return { kind: "recoverable", sources: [{ id: `archives:${fingerprint}`, key: "archives", data: archive, warnings: ["archivesOnly"] }] };
  }
  return { kind: [v2, v1, backup, records, weekly, event].some(key => raw[key] != null) ? "corrupt" : "new" };
}

export function migrateLegacy(source: LegacySource, profileId: string): SeasonProfile {
  const profile = newProfile(profileId);
  const legacy = mergeProfileData(source.data);
  const { money: _money, ownedCars, carId, upgrades, vehicleLooks, muted, volume, ...archive } = legacy;
  const oldOwnership = source.key === "archives" ? [] : ownedCars;
  for (const id of oldOwnership) {
    const entry = catalogCar(id);
    if (!entry) continue;
    const car = newOwnedCar(id === STARTER_CAR_ID ? "legacyTurbo" : "stock");
    const { turbo, ...tuning } = upgrades[id];
    car.tuning = { ...tuning, legacyTurbo: turbo, mounts: 0 };
    profile.garage.ownedById[entry.id] = car;
  }
  const selected = catalogCar(carId)?.id;
  const invalidSelection = Array.isArray(source.data.ownedCars)
    && typeof source.data.carId === "string" && !source.data.ownedCars.includes(source.data.carId);
  if (!invalidSelection && selected && profile.garage.ownedById[selected]) profile.garage.selectedCarId = selected;
  profile.garage.looks = vehicleLooks;
  profile.legacy = archive;
  profile.settings = { muted, volume };
  profile.wallet = { legacyRub: normalizedMoney(source.data.money, source.data.economyVersion) ?? 0, earnedRub: 0 };
  return profile;
}
