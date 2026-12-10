import { K05_COMPETITION } from "./missions/content/krasnodar/competition";
import { K05_ROUTE } from "./missions/content/krasnodar/layout";
import type { TandemPassReport } from "./race/competition-driving";
import type { AttemptMetrics, MissionFamily } from "./missions/types";
import { RaceLine, ScriptedRival } from "./race/rivals";

const line = K05_ROUTE.line;
const course = (entry: number, exit: number) => ({
  start: K05_ROUTE.playerSpawn, line: line.slice(entry, exit + 1), trafficSeed: 861050 + entry + exit,
});
export const TIMUR_LESSONS = {
  breakaway: { title: "Срыв задней оси", cue: "Включи ручник коротким нажатием у голубой линии, когда машина уже поворачивает.",
    course: course(2, 5), minSeconds: 0.3, timeLimit: 18 },
  hold: { title: "Удержание дуги", cue: "Поймай угол на входе и держи его в размеченной дуге. Перед финишной линией выпрямись.",
    course: course(2, 7), minSeconds: 1, timeLimit: 24 },
  transition: { title: "Перекладка", cue: "После первой дуги отпусти ручник и переведи руль в другую сторону для второй.",
    course: course(2, 14), minSeconds: 1.2, timeLimit: 36 },
  follow: { title: "Линия лидера", cue: "Начни следом за Тимуром. Повторяй его линию и оставляй между машинами 5–15 м.",
    course: course(2, 13), minSeconds: 3, timeLimit: 36 },
} as const;
export type TimurLessonId = keyof typeof TIMUR_LESSONS;

export function practiceForSeasonResult(family: MissionFamily, reason: string, metrics?: AttemptMetrics): TimurLessonId {
  if (family === "delivery") return "breakaway";
  if (family === "sprint") return "hold";
  const pairs = metrics?.tandem as TandemPassReport[][] | undefined;
  const last = pairs?.at(-1);
  if (last?.some(pass => pass.player.perZone.some(zone => zone.faults.includes("insufficient-drift")))) return "hold";
  return /transition|switch|arc|zone/.test(reason) ? "transition" : "follow";
}

export function schoolDriver(following: boolean): ScriptedRival {
  if (K05_COMPETITION.family !== "tandem") throw new Error("Missing school route");
  const script = following ? K05_COMPETITION.chase : K05_COMPETITION.lead;
  return new ScriptedRival(new RaceLine(K05_ROUTE.line), { ...script,
    speed: script.speed.map(speed => speed + (following ? 1.4 : 0)) });
}

export const SCHOOL_FINISH = K05_ROUTE.gates.at(-1)!;
export const SCHOOL_LEAD = K05_ROUTE.playerSpawn;
export const SCHOOL_FOLLOW = K05_ROUTE.rivalSpawn;
