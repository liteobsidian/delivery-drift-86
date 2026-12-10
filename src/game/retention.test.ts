import { scaleMoney } from "./economy";
import { describe, expect, it } from "vitest";
import { careerMedalPoints, completeWeeklyRoute, mapAccessFor, saveRecord, saveTimeAttackResult, timeAttackRecordKey, weeklyRoutes } from "./retention";
import { defaultProfile, mergeProfileData } from "./profile/legacy-data";
import { inspectLegacy, LEGACY_KEYS, migrateLegacy, type RawLegacy } from "./profile/migrations";
import { timeAttackCourse } from "./modes";
import { careerTimeAttackCourse } from "./career-routes";

function migrate(raw: RawLegacy) {
  const inspected = inspectLegacy(raw);
  if (inspected.kind !== "automatic") throw new Error(inspected.kind);
  return migrateLegacy(inspected.source, "fixture");
}

describe("map-specific weekly routes", () => {
  it("uses independent IDs for the same weekly route in different districts", () => {
    const date = new Date("2026-11-16T12:00:00Z");
    const tokyo = weeklyRoutes(date, "tokyo");
    const yokohama = weeklyRoutes(date, "yokohama");

    expect(tokyo).toHaveLength(3);
    expect(yokohama).toHaveLength(3);
    expect(new Set([...tokyo, ...yokohama].map((route) => route.id)).size).toBe(6);
  });

  it("keeps delivery and drift records while versioning fixed Time Attack records", () => {
    const profile = migrate({
      [LEGACY_KEYS.v1]: '{"money":0}',
      [LEGACY_KEYS.records]: JSON.stringify({
        "tokyo:delivery:ae86": 820,
        "tokyo:drift-trial:ae86": 510,
        "tokyo:time-attack:ae86": 19.4,
      }),
    });
    const records = profile.legacy!.records;
    expect(records).toEqual({ "tokyo:delivery:ae86": scaleMoney(820), "tokyo:drift-trial:ae86": 510 });
    expect(saveRecord(records, "tokyo", "time-attack", "ae86", 55)).toBe(55);
    expect(records).toHaveProperty("tokyo:time-attack-course-v1:ae86", 55);
  });

  it("retains a Sunday finish in its original week after Monday routes start", () => {
    const old = weeklyRoutes(new Date("2026-11-22T23:59:59Z"), "spb")[0];
    const current = weeklyRoutes(new Date("2026-11-23T00:00:00Z"), "spb")[0];
    const completions: Record<string, string[]> = {};
    completeWeeklyRoute(completions, current);
    completeWeeklyRoute(completions, old);
    expect(completeWeeklyRoute(completions, old)).toEqual([old.id]);
    expect(completions[current.week]).toEqual([current.id]);
  });

  it("opens maps for the best medals across cities and modes without double-counting cars", () => {
    const records = {
      "tokyo:drift-trial:ae86": 750,
      "tokyo:drift-trial:supra": 800,
      "tokyo:time-attack-course-v1:ae86": timeAttackCourse("tokyo").goldTime,
    };
    const points = careerMedalPoints(records);
    expect(points).toBe(6);
    expect(mapAccessFor("spb", 0, "tokyo", points).unlocked).toBe(true);
    expect(mapAccessFor("kazan", 0, "tokyo", points).unlocked).toBe(false);
    expect(mapAccessFor("sochi", 32, "tokyo", 0).unlocked).toBe(true);
  });
});

describe("career persistence", () => {
  it("keeps the active map within the maps open in a repaired profile", () => {
    expect(mergeProfileData({ mapId: "sochi", career: {}, legacyMaps: [] }).mapId).toBe("tokyo");
    expect(mergeProfileData({ mapId: "sochi", career: {}, legacyMaps: ["sochi"] }).mapId).toBe("sochi");
    expect(mergeProfileData({ mapId: "yokohama", career: {
      "tokyo-delivery": 1, "tokyo-drift-trial": 1, "tokyo-time-attack": 1,
    } }).mapId).toBe("yokohama");
  });

  it("keeps gate references with the fastest run for the same route and car", () => {
    const profile = defaultProfile();
    const free = timeAttackCourse("tokyo");
    const career = careerTimeAttackCourse("tokyo");
    const stored = [10, 20, 30, 40, 50];
    saveTimeAttackResult(profile, free, "ae86", 50, stored);
    saveTimeAttackResult(profile, free, "ae86", 55, [11, 22, 33, 44, 55]);
    saveTimeAttackResult(profile, career, "ae86", 45, [9, 18, 27, 36, 45]);
    const freeKey = timeAttackRecordKey(free, "ae86");
    const careerKey = timeAttackRecordKey(career, "ae86");
    expect(mergeProfileData(profile).lapSplits).toEqual({ [freeKey]: stored, [careerKey]: [9, 18, 27, 36, 45] });
    saveTimeAttackResult(profile, free, "ae86", 40, [8, 16, 24, 32, 40]);
    expect(profile.lapSplits[freeKey]).toEqual([8, 16, 24, 32, 40]);
    profile.lapSplits[freeKey] = [9, 18, 27, 36, 45];
    expect(mergeProfileData(profile).lapSplits).toEqual({ [careerKey]: [9, 18, 27, 36, 45] });
    expect(mergeProfileData({ economyVersion: profile.economyVersion, records: profile.records }).records).toEqual(profile.records);
  });

  it("repairs invalid archive fields without losing the garage", () => {
    const profile = migrate({
      [LEGACY_KEYS.v1]: JSON.stringify({
        money: 21000, deliveries: 7, carId: "silvia", ownedCars: ["ae86", "silvia"], mapId: "removed-map",
        upgrades: { silvia: { engine: 2, tires: "?", turbo: 1 } },
        unlockedAch: {}, records: { "tokyo:time-attack-course-v1:ae86": "broken", "tokyo:delivery:ae86": 800 },
        seenTutorial: true,
      }),
    });
    expect(profile.wallet.legacyRub).toBe(scaleMoney(21000));
    expect(profile.garage).toMatchObject({
      selectedCarId: "silvia",
      ownedById: { silvia: { tuning: { engine: 2, tires: 0, suspension: 0, legacyTurbo: 1 } } },
    });
    expect(profile.legacy).toMatchObject({
      deliveries: 7, mapId: "tokyo", unlockedAch: [],
      records: { "tokyo:delivery:ae86": scaleMoney(800) }, seenTutorials: { delivery: true },
    });
    expect(Object.keys(profile.legacy!.records)).toHaveLength(1);
  });

  it("normalizes historical cash independently of record units", () => {
    const profile = migrate({
      [LEGACY_KEYS.v2]: JSON.stringify({
        money: 500, bestEarn: 300, totalEarn: 1000, driftBest: 800, records: {
          "tokyo:delivery:ae86": 300,
          "tokyo:drift-trial:ae86": 800,
          "tokyo:time-attack-course-v1:ae86": 40.2,
          "tokyo:radio-silence:ae86": 750,
        },
      }),
    });
    expect(profile.wallet.legacyRub).toBe(76074);
    expect(profile.legacy).toMatchObject({
      bestEarn: 45644, totalEarn: 152148, driftBest: 800, records: {
        "tokyo:delivery:ae86": 45644,
        "tokyo:drift-trial:ae86": 800,
        "tokyo:time-attack-course-v1:ae86": 40.2,
        "tokyo:radio-silence:ae86": 750,
      },
    });
  });
});
