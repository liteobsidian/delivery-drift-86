import { describe, expect, it } from "vitest";
import { advanceCampaign, arriveChapter, completeCredits, getMissionAccess } from "./campaign";
import { CHAPTERS, STORY_MISSIONS } from "./content/manifest";
import { newProfile } from "../profile/model";

const result = (missionId: string, family: "delivery" | "sprint" | "tandem") => ({
  missionId, family, status: family === "delivery" ? "completed" as const : "won" as const,
  progress: { missionCompleted: missionId },
});

describe("season progression", () => {
  it("walks all 36 IDs in order, rejects skips and requires arrival after each final", () => {
    const profile = newProfile("test");
    const { career } = profile;
    for (const [index, mission] of STORY_MISSIONS.entries()) {
      for (const later of STORY_MISSIONS.slice(index + 1)) {
        expect(getMissionAccess(career, later.id).kind).toBe("locked");
        expect(advanceCampaign(career, result(later.id, later.family))).toBeUndefined();
      }
      if (index && index % 6 === 0) {
        expect(getMissionAccess(career, mission.id)).toMatchObject({ kind: "locked", reason: "arrival" });
        const arrival = arriveChapter(career, career.pendingInvitationId!);
        expect(arrival?.eventId).toBe(CHAPTERS[index / 6].scenes[0]);
        Object.assign(career, arrival!.career);
        expect(arriveChapter(career, `invite:${mission.id}`)).toBeUndefined();
      }
      expect(getMissionAccess(career, mission.id)).toEqual({ kind: "available" });
      const completion = advanceCampaign(career, result(mission.id, mission.family));
      Object.assign(career, completion!.career);
      expect(getMissionAccess(career, mission.id)).toEqual({ kind: "completed" });
      expect(advanceCampaign(career, result(mission.id, mission.family))).toBeUndefined();
    }
    expect(career.completedMissionIds).toHaveLength(36);
    expect(completeCredits(career)?.career.creditsCompleted).toBe(true);
  });

  it("requires a qualifying story result", () => {
    const { career } = newProfile("test");
    const k01 = result("K01", "delivery");
    expect(advanceCampaign(career, { ...k01, progress: undefined })).toBeUndefined();
    expect(advanceCampaign(career, { ...k01, status: "failed" })).toBeUndefined();
    expect(advanceCampaign(career, { ...k01, family: "sprint" })).toBeUndefined();
  });
});
