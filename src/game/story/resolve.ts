import type { SeasonProfile } from "../profile/model";
import { scenes, startSheet } from "./catalog";
import type { ResolvedScene, SceneId, SceneState } from "./types";

// Existing profiles store these lines as prose. Preserve the chosen reply and update its cast.
const legacyClosingNames = {
  "Аня, освобожусь": "Алён, освобожусь",
  "Алёна, освобожусь": "Алён, освобожусь",
  "Передайте Ане": "Передайте Алёне",
  "Кирилл подтвердит": "Костян подтвердит",
  "Лера внесла изменение": "Лысый внёс изменение",
  "встречу Аню": "встречу Алёну",
} as const;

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
      line: node.id === "close" && memory[`last:${id}`]
        ? Object.entries(legacyClosingNames).reduce((line, [before, after]) => line.replace(before, after), memory[`last:${id}`])
        : typeof node.line === "function" ? node.line(memory) : node.line,
    })),
  };
}

export function resolveStartSheet(profile: SeasonProfile): string {
  const memory = profile.story.choices;
  const reply = memory["brief:T03"];
  if (reply === "Ты лично сказал Лере новое время. Она успела поправить нашу очередь.") return startSheet({ leraNotice: "direct" });
  if (reply === "Тимур передал Лере новое время. Она внесла нас в очередь.") return startSheet({ leraNotice: "timur" });
  return reply ?? startSheet(memory);
}
