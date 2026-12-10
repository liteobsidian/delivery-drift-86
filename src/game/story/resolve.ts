import type { SeasonProfile } from "../profile/model";
import { scenes, startSheet } from "./catalog";
import type { ResolvedScene, SceneId, SceneState } from "./types";

export function isSceneId(id: string): id is SceneId {
  return Object.hasOwn(scenes, id);
}

export function sceneUnlocked(id: SceneId, profile: SeasonProfile): boolean {
  return profile.story.eventIds.includes(id) || id === "K-A";
}

export function resolveScene(id: SceneId, profile: SeasonProfile): ResolvedScene | undefined {
  if (!sceneUnlocked(id, profile)) return undefined;
  const scene = scenes[id];
  const memory = profile.story.choices;
  const beat = memory[`beat:${id}`];
  const state = memory[`state:${id}`] as SceneState | undefined;
  return {
    ...scene,
    state: state ?? "queued",
    resumeBeat: scene.beats.some(node => node.id === beat) ? beat : scene.beats[0].id,
    beats: scene.beats.map(node => ({
      ...node,
      line: node.id === "close" && memory[`last:${id}`] ? memory[`last:${id}`]
        : typeof node.line === "function" ? node.line(memory) : node.line,
    })),
  };
}

export function resolveStartSheet(profile: SeasonProfile): string {
  return profile.story.choices["brief:T03"] ?? startSheet(profile.story.choices);
}
