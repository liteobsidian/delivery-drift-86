import { describe, expect, it } from "vitest";
import { getMissionAccess } from "../missions/campaign";
import { newProfile } from "../profile/model";
import { applyProfileStage, currentStage } from "./profile-stage";

describe("staging profile stage", () => {
  it("opens a chapter at the selected mission without granting race payouts or receipts", () => {
    const profile = newProfile("slot-only");
    expect(applyProfileStage(profile, { stage: "P03", rub: 43000, cars: ["vaz2107turbo", "ae86"], selected: "ae86" })).toBe(true);
    expect(currentStage(profile)).toBe("P03");
    expect(getMissionAccess(profile.career, "P02").kind).toBe("completed");
    expect(getMissionAccess(profile.career, "P03").kind).toBe("available");
    expect(getMissionAccess(profile.career, "P04").kind).toBe("locked");
    expect(profile.story.choices["state:P-A"]).toBe("skipped");
    expect(profile.story.choices["state:P-B"]).toBeUndefined();
    expect(profile.wallet).toEqual({ legacyRub: 0, earnedRub: 43000 });
    expect(profile.garage.selectedCarId).toBe("ae86");
    expect(profile.records).toEqual({});
  });

  it("exposes invitation and credits checkpoints with the correct prerequisites", () => {
    const profile = newProfile("slot-only");
    const fields = { rub: 8000, cars: ["vaz2107turbo"], selected: "vaz2107turbo" };
    expect(applyProfileStage(profile, { ...fields, stage: "invite:Y01" })).toBe(true);
    expect(profile.career.invitationId).toBe("P01");
    expect(profile.career.pendingInvitationId).toBe("invite:Y01");
    expect(profile.story.eventIds).toContain("P-D");
    expect(profile.story.choices["state:P-D"]).toBeUndefined();
    expect(applyProfileStage(profile, { ...fields, stage: "credits-completed" })).toBe(true);
    expect(profile.career.creditsCompleted).toBe(true);
    expect(profile.story.choices["state:T-D"]).toBe("skipped");
    expect(applyProfileStage(profile, { ...fields, stage: "K01" })).toBe(true);
    expect(profile.career).toEqual({ invitationId: "K01", completedMissionIds: [] });
    expect(profile.story.eventIds).toEqual(["K-A"]);
    expect(profile.story.choices["state:K-A"]).toBeUndefined();
  });

  it("does not mutate the snapshot on invalid money, mission, car or selection", () => {
    const profile = newProfile("slot-only");
    const unchanged = structuredClone(profile);
    const valid = { stage: "Q01", rub: 8000, cars: ["vaz2107turbo"], selected: "vaz2107turbo" };
    for (const fields of [{ rub: -1 }, { rub: 1.5 }, { stage: "Q07" }, { cars: ["fake"] }, { cars: ["ae86"] }, { selected: "ae86" }]) {
      expect(applyProfileStage(profile, { ...valid, ...fields })).toBe(false);
      expect(profile).toEqual(unchanged);
    }
  });
});
