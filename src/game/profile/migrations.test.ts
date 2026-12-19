import { expect, test } from "vitest";
import { garageLooks, inspectLegacy, LEGACY_KEYS, migrateLegacy } from "./migrations";

const { v1, v2, backup } = LEGACY_KEYS;

test.each([
  [v1, '{"money":500}'],
  [v2, '{"money":76074,"economyVersion":1}'],
])("normalizes the historical wallet once for %s", (key, raw) => {
  const inspection = inspectLegacy({ [key]: raw });
  if (inspection.kind !== "automatic") throw new Error(inspection.kind);
  expect(migrateLegacy(inspection.source, "fixture").wallet).toEqual({ legacyRub: 76074, earnedRub: 0 });
});

test("offers the checked backup first and never consumes a future primary", () => {
  expect(inspectLegacy({ [v2]: "bad", [backup]: '{"money":1}', [v1]: '{"money":2}' }))
    .toMatchObject({ kind: "recoverable", sources: [{ key: backup }, { key: v1 }] });
  expect(inspectLegacy({ [v2]: '{"money":1,"economyVersion":9}', [backup]: '{"money":2}' }).kind)
    .toBe("unsupported");
});

test("preserves Turbo and a gap in ownership without paying a starter grant", () => {
  const inspection = inspectLegacy({
    [v2]: '{"economyVersion":1,"money":0,"carId":"r34","ownedCars":["r34","vaz2107turbo"],"upgrades":{"vaz2107turbo":{"turbo":2}}}',
  });
  if (inspection.kind !== "automatic") throw new Error(inspection.kind);
  const profile = migrateLegacy(inspection.source, "fixture");
  expect(profile.garage.selectedCarId).toBe("r34");
  expect(Object.keys(profile.garage.ownedById).sort()).toEqual(["ae86", "r34", "vaz2107turbo"]);
  expect(profile.garage.ownedById.vaz2107turbo).toMatchObject({ variant: "legacyTurbo", tuning: { legacyTurbo: 2 } });
  expect(profile.wallet).toEqual({ legacyRub: 0, earnedRub: 0 });
});

test("ignores archive-only keys and does not restore old gameplay state", () => {
  expect(inspectLegacy({})).toEqual({ kind: "new" });
  const result = inspectLegacy({ [v2]: JSON.stringify({
    money: 500, career: { tokyo: 3 }, weeklyCompletions: {}, rewardPuzzle: { fragments: 3, paint: 2 },
  }) });
  if (result.kind !== "automatic") throw new Error(result.kind);
  const profile = migrateLegacy(result.source, "fixture");
  expect(profile.garage.looks.ae86?.wrap).toBe("reward-2");
  expect(profile).not.toHaveProperty("legacy");
  expect(profile.career.completedMissionIds).toEqual([]);
  const previous = { ...profile, garage: { ...profile.garage, looks: {}, looksVersion: undefined },
    legacy: { rewardPuzzle: { fragments: 3, paint: 2 } } };
  expect(garageLooks(previous).ae86?.wrap).toBe("reward-2");
  expect(garageLooks({ ...previous, garage: { ...previous.garage, looksVersion: 1 } }).ae86).toBeUndefined();
});
