import { expect, it } from "vitest";
import { inspectLegacy, LEGACY_KEYS, migrateLegacy } from "../profile/migrations";
import { legacyArchive } from "./legacy-archive";

it("shows only received legacy items and the exact prior events, without modifying the profile", () => {
  const inspected = inspectLegacy({ [LEGACY_KEYS.v2]: JSON.stringify({
    economyVersion: 1, money: 3000, career: { "tokyo-delivery": 3 },
    rewardPuzzle: { fragments: 3, paint: 2 },
    weeklyCompletions: { "2026-11-30": ["2026-11-30-1"] },
    unlockedAch: ["first-delivery"],
  }) });
  if (inspected.kind !== "automatic") throw new Error("Missing legacy profile");
  const profile = migrateLegacy(inspected.source, "archived");
  const before = structuredClone(profile);
  const items = legacyArchive(profile.legacy);
  expect(items.map(item => item.title)).toEqual([
    "Янтарь порта", "Неон причала", "Первый заказ", "Ночной экспресс", "Первая доставка",
  ]);
  expect(profile).toEqual(before);
  expect(legacyArchive(undefined)).toEqual([]);
});
