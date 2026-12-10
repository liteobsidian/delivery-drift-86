import { describe, expect, it } from "vitest";
import { inspectLegacy, LEGACY_KEYS, migrateLegacy } from "../profile/migrations";
import { newProfile } from "../profile/model";
import { projectBoard, projectHome } from "./models";

describe("season screen projections", () => {
  it("uses career completion and the published city, independently of wallet and legacy records", () => {
    const profile = newProfile("ui");
    profile.wallet.earnedRub = 800_000;
    profile.records.K06 = { status: "won", elapsedTicks: 1500 };
    const first = projectHome(profile);
    expect(first.city.cityId).toBe("krasnodar");
    expect(first.mission?.mission.missionId).toBe("K01");
    expect(first.pendingScene?.id).toBe("K-A");
    expect(first.opensGarage).toBe(false);
    expect(projectBoard(profile, "club", "krasnodar").story).toBeUndefined();
    profile.story.choices["state:K-A"] = "skipped";
    profile.career.completedMissionIds = ["K01", "K02"];
    expect(projectHome(profile).mission?.mission.missionId).toBe("K03");
    expect(projectHome(profile).opensGarage).toBe(true);
    expect(projectBoard(profile, "work", "krasnodar").story).toBeUndefined();
    expect(projectBoard(profile, "club", "krasnodar").story?.mission.missionId).toBe("K03");
  });

  it.each([false, true])("waits for each closing scene before enabling travel (migrated: %s)", migrated => {
    const imported = inspectLegacy({ [LEGACY_KEYS.v2]: '{"economyVersion":1,"money":10000}' });
    if (imported.kind !== "automatic") throw new Error("Missing legacy profile fixture");
    const profile = migrated ? migrateLegacy(imported.source, "ui") : newProfile("ui");
    profile.story.choices["state:K-A"] = "seen";
    for (const [prefix, next, nextCity, canArrive] of [
      ["K", "S01", "sochi", true], ["S", "Q01", "kazan", true], ["Q", "P01", "spb", true],
      ["P", "Y01", "yokohama", true], ["Y", "T01", "tokyo", true],
    ] as const) {
      profile.career.completedMissionIds.push(...Array.from({ length: 6 }, (_, index) => `${prefix}0${index + 1}`));
      profile.career.invitationId = `${prefix}01`;
      profile.career.pendingInvitationId = `invite:${next}`;
      profile.story.eventIds.push(`${prefix}-D`);
      expect(projectHome(profile)).toMatchObject({ invitation: { cityId: nextCity }, canArrive: false, mission: undefined,
        invitationScene: `${prefix}-D` });
      profile.story.choices[`state:${prefix}-D`] = migrated ? "skipped" : "seen";
      expect(projectHome(profile)).toMatchObject({ invitation: { cityId: nextCity }, canArrive, mission: undefined });
    }
  });

  it("shows a practice race from the selected city's club", () => {
    const profile = newProfile("club");
    profile.career.completedMissionIds = ["K01", "K02", "K03", "K04", "K05", "K06", "S01", "S02", "S03"];
    expect(projectBoard(profile, "club", "krasnodar").practice?.mission.missionId).toBe("K06");
    expect(projectBoard(profile, "club", "sochi").practice?.mission.missionId).toBe("S03");
    expect(projectBoard(profile, "club", "kazan").practice).toBeUndefined();
  });
});
