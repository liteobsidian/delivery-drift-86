import type { SeasonProfile } from "../profile/model";
import { isSceneId, resolveScene } from "./resolve";

export function projectJournal(profile: SeasonProfile) {
  return [...new Set(["K-A", ...profile.story.eventIds])].filter(isSceneId).flatMap(id => {
    const scene = resolveScene(id, profile);
    if (!scene) return [];
    const key = scene.beats.find(beat => beat.choice)?.choice?.key;
    return [{
      id, title: scene.title, place: scene.place,
      state: scene.state,
      decisionOpen: !!key && !profile.story.choices[key],
    }];
  });
}

export function projectDeliverySectors(profile: SeasonProfile) {
  return Object.values(profile.story.deliverySectors ?? {});
}
