import { CAR_CATALOG, STARTER_CAR_ID } from "../garage/catalog";
import { getCurrentMission } from "../missions/campaign";
import { CHAPTERS, STORY_MISSIONS } from "../missions/content/manifest";
import { getStoryCard } from "../missions/content/registry";
import { newOwnedCar, type SeasonProfile } from "../profile/model";
import { scenes } from "../story/catalog";

const sceneSteps = [0, 2, 4, 6];
const chapters = CHAPTERS.map((chapter, index) => ({
  ...chapter, index,
  missions: chapter.missions.filter(mission => getStoryCard(mission.id)),
}));

export const stageOptions = chapters.filter(chapter => chapter.missions.length).map(chapter => ({
  index: chapter.index,
  title: chapter.name,
  options: [
    ...chapter.missions.map(mission => ({ id: mission.id, title: `${mission.id} · ${mission.title}` })),
    ...(chapter.missions.length === 6 && chapters[chapter.index + 1]?.missions.length
      ? [{ id: `invite:${chapters[chapter.index + 1].missions[0].id}`, title: `Приглашение · ${chapters[chapter.index + 1].name}` }] : []),
    ...(chapter.id === "T" && chapter.missions.length === 6 ? [
      { id: "epilogue", title: "Эпилог и титры" },
      { id: "credits-completed", title: "Свободная игра после титров" },
    ] : []),
  ],
}));

export function currentStage(profile: SeasonProfile): string {
  return profile.career.pendingInvitationId ?? getCurrentMission(profile.career)
    ?? (profile.career.creditsCompleted ? "credits-completed" : "epilogue");
}

export function stageProgress(stage: string) {
  const chapter = stageOptions.find(group => group.options.some(option => option.id === stage))?.index;
  if (chapter === undefined) return undefined;
  const missionIndex = STORY_MISSIONS.findIndex(mission => mission.id === stage);
  const completed = missionIndex >= 0 ? missionIndex : (chapter + 1) * 6;
  return { chapter, completed };
}

interface StageEdit {
  stage: string;
  rub: number;
  cars: string[];
  selected: string;
}

export function applyProfileStage(profile: SeasonProfile, { stage, rub, cars, selected }: StageEdit): boolean {
  const owned = CAR_CATALOG.filter(car => cars.includes(car.id)).map(car => car.id);
  const selectedCar = owned.find(carId => carId === selected);
  const progress = stageProgress(stage);
  if (!progress || !Number.isSafeInteger(rub) || rub < 0 || !selectedCar
    || owned.length !== cars.length || !owned.includes(STARTER_CAR_ID)) return false;

  if (currentStage(profile) !== stage) {
    const { chapter, completed } = progress;
    const invitation = stage.startsWith("invite:") ? stage : undefined;
    const credits = stage === "credits-completed";
    const rewind = completed < profile.career.completedMissionIds.length || !!profile.career.creditsCompleted;
    const previous = profile.story;
    const eventIds: string[] = [];
    const choices: Record<string, string> = {};
    for (const [index, city] of CHAPTERS.entries()) {
      if (index > chapter) break;
      for (const [step, id] of city.scenes.entries()) {
        const openedAt = index * 6 + sceneSteps[step];
        if (openedAt > completed) continue;
        eventIds.push(id);
        const state = previous.choices[`state:${id}`];
        const atCheckpoint = index === chapter && openedAt === completed && !credits;
        if (atCheckpoint && rewind) continue;
        if (state === "seen" || state === "skipped" || atCheckpoint && state) {
          for (const field of ["state", "beat", "last"]) {
            const key = `${field}:${id}`;
            if (previous.choices[key] !== undefined) choices[key] = previous.choices[key];
          }
          for (const beat of scenes[id].beats) {
            const key = beat.choice?.key;
            if (key && previous.choices[key] !== undefined) choices[key] = previous.choices[key];
          }
        } else if (!atCheckpoint) {
          choices[`state:${id}`] = "skipped";
        }
      }
    }
    if (credits) eventIds.push("credits-completed");
    profile.career = {
      invitationId: CHAPTERS[chapter].missions[0].id,
      completedMissionIds: STORY_MISSIONS.slice(0, completed).map(mission => mission.id),
      ...(invitation ? { pendingInvitationId: invitation } : {}),
      ...(credits ? { creditsCompleted: true } : {}),
    };
    profile.story = { ...previous, eventIds, choices };
  }

  const legacyRub = Math.min(profile.wallet.legacyRub, rub);
  profile.wallet = { legacyRub, earnedRub: rub - legacyRub };
  const existing = profile.garage;
  profile.garage = {
    selectedCarId: selectedCar,
    ownedById: Object.fromEntries(owned.map(id => [id, existing.ownedById[id] ?? newOwnedCar()])),
    looks: Object.fromEntries(owned.flatMap(id => existing.looks[id] ? [[id, existing.looks[id]]] : [])),
  };
  return true;
}
