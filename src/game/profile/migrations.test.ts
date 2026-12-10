import { expect, test } from "vitest";
import { inspectLegacy, LEGACY_KEYS, migrateLegacy } from "./migrations";

const { v1, v2, backup, records } = LEGACY_KEYS;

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

test("requires explicit recovery from archives", () => {
  expect(inspectLegacy({ [records]: "{}" })).toMatchObject({ kind: "recoverable" });
  expect(inspectLegacy({}).kind).toBe("new");
});
