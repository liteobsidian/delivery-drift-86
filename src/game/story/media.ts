import type { Chapter, SceneId, Speaker } from "./types";

const files = import.meta.glob<string>("../../assets/story/*.webp", { query: "?url", import: "default", eager: true });
function art(name: string): string | undefined { return files[`../../assets/story/${name}.webp`]; }

const portraitNames: Record<Speaker, string> = {
  "Илья": "ilya", "Тимур": "timur", "Даша": "dasha", "Лера": "lera", "Кирилл": "kirill",
  "Аня": "anya", "Мика Сато": "mika", "Ника": "nika", "Кэн": "ken", "Рустам": "rustam", "Вера": "vera",
};
const locations: Record<SceneId[0], string> = { K: "krasnodar", S: "sochi", Q: "kazan", P: "petersburg", Y: "yokohama", T: "tokyo" };
const gestureScenes: Partial<Record<SceneId, string>> = { "K-A": "strap", "S-C": "phone", "Q-C": "schedule", "P-D": "signature", "Y-A": "tire", "T-D": "flag" };

export function portrait(speaker: Speaker) { return art(portraitNames[speaker]); }
export function expression(speaker: Speaker, mood: "attentive" | "amused" | "focused" | "concerned" | "relieved") {
  return art(`${portraitNames[speaker]}-${mood}`);
}
export function pose(speaker: Speaker, slot: 1 | 2) {
  return art(`${portraitNames[speaker]}-pose-${slot}`);
}
export function location(id: SceneId) {
  const city = locations[id[0] as Chapter];
  const time = id.endsWith("-B") || id.endsWith("-D") ? "night" : "day";
  return id === "P-D" ? art("petersburg-office") : art(`${city}-${time}`);
}
export function gesture(id: SceneId) {
  const name = gestureScenes[id];
  return name ? { still: art(name), motion: art(`${name}-motion`) } : undefined;
}
export function photoDecision(include: boolean) {
  return art(include ? "decision-photo" : "decision-envelope");
}
export function homeArt(chapter: Chapter) { return art(`${locations[chapter]}-day`); }
