import { cityLayoutFor, type CityPoint } from "./map-layouts";
import { timeAttackCourse, type TimeAttackCourse } from "./modes";
import type { MapId } from "./types";

const tokyoRing = cityLayoutFor("tokyo").roads.find(({ id }) => id === "drift-ring")!;

export const TOKYO_DELIVERY = {
  start: { x: 0, z: -64, heading: Math.PI },
  line: [{ x: 0, z: -116 }, { x: 58, z: -116 }],
  dest: { x: 58, z: -116 },
  timeLimit: 55,
  trafficSeed: 86101,
  hint: "Старт на северной прямой. После светофора поверни направо к точке доставки.",
};

export const TOKYO_DRIFT = {
  start: { x: 44, z: -16, heading: 0 },
  line: tokyoRing.points.slice(0, 17),
  trafficSeed: 86102,
  starSeconds: [0.6, 1.5, 2.5],
  hint: "Разгонись до голубой линии, удержи занос по розовой дуге и выпрямись у золотой линии.",
};

export const TOKYO_CAREER_COURSE_KEY = "career-outer-ring-v1";
export const TOKYO_CAREER_COURSE_NAME = "Внешнее кольцо · карьера";
export const TOKYO_FINAL_TRAFFIC_SEED = 86103;
export const TOKYO_FINAL_HINT = "Пройди четыре контрольные точки на внешнем кольце и вернись к линии старта.";

const TOKYO_FINAL_GATES: CityPoint[] = [
  { x: 116, z: -96 },
  { x: 96, z: 116 },
  { x: -116, z: 96 },
  { x: -116, z: -58 },
];
const TOKYO_FINAL_GATE_NAMES = ["Восточный поворот", "Южный поворот", "Западный поворот", "Западная прямая", "Финиш"];

export function careerTimeAttackCourse(map: MapId): TimeAttackCourse {
  const base = timeAttackCourse(map);
  if (map !== "tokyo") return base;
  return {
    ...base,
    name: TOKYO_CAREER_COURSE_NAME,
    checkpoints: [...TOKYO_FINAL_GATES, base.start],
    checkpointNames: TOKYO_FINAL_GATE_NAMES,
    recordKey: TOKYO_CAREER_COURSE_KEY,
  };
}
