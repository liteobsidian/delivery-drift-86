import type { SeasonProfile } from "../profile/model";
import { resolveScene, resolveStartSheet } from "./resolve";
import type { StoryCommand } from "./types";

export function applyStoryCommand(profile: SeasonProfile, command: StoryCommand): boolean {
  const { sceneId, sceneVersion, opId } = command;
  const scene = resolveScene(sceneId, profile);
  const memory = profile.story.choices;
  if (!scene || sceneVersion !== scene.sceneVersion || !opId || memory[`op:${opId}`]) return false;
  switch (command.kind) {
    case "show":
      if (scene.state === "seen" || scene.state === "skipped" || !scene.beats.some(beat => beat.id === command.beatId)) return false;
      if (scene.dependsOn) memory[scene.dependsOn] ??= "deferredDefault";
      memory[`state:${sceneId}`] = "inProgress";
      memory[`beat:${sceneId}`] = command.beatId;
      break;
    case "choose": {
      const index = scene.beats.findIndex(beat => beat.id === command.beatId);
      const choice = scene.beats[index]?.choice;
      if (choice?.key !== command.key || memory[choice.key] || !choice.options.some(([option]) => option === command.option)) return false;
      memory[choice.key] = command.option;
      if (scene.state !== "seen" && scene.state !== "skipped") {
        memory[`state:${sceneId}`] = "inProgress";
        memory[`beat:${sceneId}`] = scene.beats[index + 1]?.id ?? command.beatId;
      }
      break;
    }
    case "exit":
      if (scene.state === "seen" || scene.state === "skipped") return false;
      if (scene.dependsOn) memory[scene.dependsOn] ??= "deferredDefault";
      memory[`state:${sceneId}`] = command.state;
      memory[`last:${sceneId}`] = scene.beats.at(-1)!.line;
      break;
  }
  memory[`op:${opId}`] = "1";
  return true;
}

export function visitStartSheet(profile: SeasonProfile): boolean {
  const memory = profile.story.choices;
  if (memory["brief:T03"]) return false;
  memory["brief:T03"] = resolveStartSheet(profile);
  memory.leraNotice ??= "deferredDefault";
  return true;
}
