import type { SeasonProfile } from "../profile/model";
import { CHAPTERS, STORY_BY_ID, STORY_MISSIONS, type CityId } from "./content/manifest";
import type { RaceResult } from "./types";

type Career = SeasonProfile["career"];

export type MissionAccess =
  | { kind: "available" | "completed" }
  | { kind: "locked"; reason: "unknown" | "prerequisite" | "arrival"; requiredId?: string };

export interface CampaignDelta {
  career: Career;
  eventId?: string;
  chapterCost?: { id: string; rub: number };
}

export function getCurrentMission(career: Career): string | undefined {
  return STORY_MISSIONS.find(mission => !career.completedMissionIds.includes(mission.id))?.id;
}

export function hasArrived(career: Career, cityId: CityId): boolean {
  const chapter = CHAPTERS.findIndex(item => item.cityId === cityId);
  const arrival = STORY_BY_ID.get(career.invitationId);
  return chapter >= 0 && chapter <= (arrival?.chapter ?? 0);
}

export function getMissionAccess(career: Career, missionId: string): MissionAccess {
  const mission = STORY_BY_ID.get(missionId);
  if (!mission) return { kind: "locked", reason: "unknown" };
  const current = getCurrentMission(career);
  if (current !== missionId && current && STORY_MISSIONS.findIndex(row => row.id === current) <
      STORY_MISSIONS.findIndex(row => row.id === missionId)) {
    return { kind: "locked", reason: "prerequisite", requiredId: current };
  }
  if (!hasArrived(career, mission.cityId)) {
    return { kind: "locked", reason: "arrival", requiredId: `invite:${CHAPTERS[mission.chapter].missions[0].id}` };
  }
  return { kind: career.completedMissionIds.includes(missionId) ? "completed" : "available" };
}

export function advanceCampaign(
  career: Career, result: Pick<RaceResult, "missionId" | "family" | "status" | "progress">,
): CampaignDelta | undefined {
  const mission = STORY_BY_ID.get(result.missionId);
  if (!mission || mission.family !== result.family || result.progress?.missionCompleted !== mission.id
    || result.status !== (mission.family === "delivery" ? "completed" : "won")
    || getMissionAccess(career, mission.id).kind !== "available") return undefined;
  const chapter = CHAPTERS[mission.chapter];
  const next = CHAPTERS[mission.chapter + 1]?.missions[0];
  const pendingInvitationId = mission.step === 5 && next ? `invite:${next.id}` : career.pendingInvitationId;
  const eventId = mission.step === 1 ? chapter.scenes[1]
    : mission.step === 3 ? chapter.scenes[2] : mission.step === 5 ? chapter.scenes[3] : undefined;
  return {
    career: { ...career, pendingInvitationId, completedMissionIds: [...career.completedMissionIds, mission.id] },
    eventId,
    chapterCost: mission.step === 5 ? { id: `living:${chapter.id}`, rub: chapter.livingCost } : undefined,
  };
}

export function arriveChapter(career: Career, invitationId: string): CampaignDelta | undefined {
  if (career.pendingInvitationId !== invitationId) return undefined;
  const mission = STORY_BY_ID.get(invitationId.slice("invite:".length));
  const previous = mission && CHAPTERS[mission.chapter - 1];
  if (!mission || mission.step !== 0 || !previous || !hasArrived(career, previous.cityId)
    || !career.completedMissionIds.includes(previous.missions[5].id)) return undefined;
  return {
    career: { ...career, invitationId: mission.id, pendingInvitationId: undefined },
    eventId: CHAPTERS[mission.chapter].scenes[0],
  };
}

export function unreadInvitationScene(profile: Pick<SeasonProfile, "career" | "story">) {
  const pending = profile.career.pendingInvitationId;
  const destination = pending && STORY_BY_ID.get(pending.slice("invite:".length));
  const previous = destination && CHAPTERS[destination.chapter - 1];
  if (!previous) return undefined;
  const sceneId = previous.scenes[3];
  const state = profile.story.choices[`state:${sceneId}`];
  return state === "seen" || state === "skipped" ? undefined : sceneId;
}

export function completeCredits(career: Career): CampaignDelta | undefined {
  if (career.creditsCompleted || getMissionAccess(career, "T06").kind !== "completed") return undefined;
  return { career: { ...career, creditsCompleted: true }, eventId: "credits-completed" };
}
