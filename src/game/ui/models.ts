import { getCurrentMission, getMissionAccess, unreadInvitationScene } from "../missions/campaign";
import { CHAPTERS, STORY_BY_ID, type CityId } from "../missions/content/manifest";
import { getStoryCard, PUBLISHED_CONTENT } from "../missions/content/registry";
import type { SeasonProfile } from "../profile/model";
import type { SeasonCard } from "../missions/season-entry";
import { projectJournal } from "../story/journal";
import { answered, messages } from "../story/messages";

export function timeLimitLabel(card: SeasonCard): string {
  const race = card.route.competition;
  return race?.family === "tandem" ? `${race.roleTimeLimit} с на проезд` : `${card.mission.rules.timeLimit} с`;
}

export function projectHome(profile: SeasonProfile) {
  const { career } = profile;
  const missionId = getCurrentMission(career);
  const mission = missionId && getMissionAccess(career, missionId).kind === "available" ? getStoryCard(missionId) : undefined;
  const chapter = CHAPTERS[STORY_BY_ID.get(career.invitationId)?.chapter ?? 0];
  const journal = projectJournal(profile);
  const pendingScene = journal.find(item => item.state === "queued" || item.state === "inProgress");
  const invitation = CHAPTERS.find(city => `invite:${city.missions[0].id}` === career.pendingInvitationId);
  const invitationScene = unreadInvitationScene(profile);
  const inbox = journal.filter(note => note.state === "queued" && answered(profile, note.id) === undefined);
  const incoming = inbox.find(note => note.id === invitationScene) ?? inbox[0];
  const notice = incoming ? messages[incoming.id] : undefined;
  return {
    revision: profile.revision, city: chapter, mission, pendingScene, invitation, invitationScene,
    canArrive: !!invitation && !invitationScene && PUBLISHED_CONTENT.some(city => city.cityId === invitation.cityId),
    opensGarage: career.completedMissionIds.includes("K01") || !!profile.garage.ownedById.ae86,
    unread: inbox.length + Number(!!invitation && !invitationScene),
    notice: notice ? { sender: notice[0], preview: notice[1] }
      : invitation && !invitationScene ? { sender: invitation.name, preview: "Новое приглашение в клуб" } : undefined,
    isFirst: !career.completedMissionIds.length && journal[0]?.state === "queued",
    campaignFinished: career.completedMissionIds.includes("T06"),
  };
}

export function projectBoard(profile: SeasonProfile, screen: "work" | "club", cityId: CityId) {
  const home = projectHome(profile);
  const story = home.mission;
  const accepts = screen === "work" ? story?.mission.family === "delivery" : story && story.mission.family !== "delivery";
  const practice = screen === "club" ? [...profile.career.completedMissionIds].reverse()
    .map(id => getStoryCard(id, "practice"))
    .find(card => card?.route.mapId === cityId && card.mission.family !== "delivery") : undefined;
  return {
    revision: profile.revision, cityId, story: accepts && story?.route.mapId === cityId ? story : undefined, practice,
    unlocked: profile.career.completedMissionIds.includes("K01"),
  };
}

export function publishedCard(missionId: string): SeasonCard | undefined {
  return PUBLISHED_CONTENT.flatMap(city => [...city.storyCards, ...city.freeCards, ...city.rematchCards])
    .find(card => card.mission.missionId === missionId);
}
