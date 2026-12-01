import { cityLayoutFor, type CityPoint } from "./map-layouts";
import { timeAttackCourse, type TimeAttackCourse } from "./modes";
import type { MapId } from "./types";
import { PORT_DELIVERIES, PORT_DRIFT, PORT_FINAL } from "./port-career";
import { PETERBURG_DELIVERY, PETERBURG_DRIFT, PETERBURG_FINAL } from "./peterburg-career";
import { KAZAN_DELIVERY, KAZAN_DEPOT_DELIVERY, KAZAN_DRIFT, KAZAN_FINAL, SOCHI_DELIVERY, SOCHI_DRIFT, SOCHI_FINAL } from "./final-chapters";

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

const TOKYO_FINAL = {
  recordKey: "career-outer-ring-v1", name: "Внешнее кольцо · карьера", trafficSeed: 86103,
  hint: "Пройди четыре контрольные точки на внешнем кольце и вернись к линии старта.",
  gates: [{ x: 116, z: -96 }, { x: 96, z: 116 }, { x: -116, z: 96 }, { x: -116, z: -58 }],
  gateNames: ["Восточный поворот", "Южный поворот", "Западный поворот", "Западная прямая", "Финиш"],
};

export const careerDeliveries = { spb: PETERBURG_DELIVERY, kazan: KAZAN_DELIVERY, sochi: SOCHI_DELIVERY };
export const careerDeliveryChoices = {
  yokohama: PORT_DELIVERIES,
  kazan: [KAZAN_DELIVERY, KAZAN_DEPOT_DELIVERY],
};

export const careerFinals: Record<MapId, typeof TOKYO_FINAL> = {
  tokyo: TOKYO_FINAL, yokohama: PORT_FINAL, spb: PETERBURG_FINAL, kazan: KAZAN_FINAL, sochi: SOCHI_FINAL,
};
export const careerDriftRoutes: Record<MapId, { start: CityPoint & { heading: number }; line: readonly CityPoint[]; hint: string; trafficSeed: number }> = {
  tokyo: TOKYO_DRIFT, yokohama: PORT_DRIFT, spb: PETERBURG_DRIFT, kazan: KAZAN_DRIFT, sochi: SOCHI_DRIFT,
};

export function careerTimeAttackCourse(map: MapId): TimeAttackCourse {
  const base = timeAttackCourse(map);
  const final = careerFinals[map];
  return {
    ...base,
    name: final.name,
    checkpoints: [...final.gates, base.start],
    checkpointNames: final.gateNames,
    recordKey: final.recordKey,
  };
}
