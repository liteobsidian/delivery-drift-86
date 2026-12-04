import { scaleMoney } from "./economy";
import { cityLayoutFor } from "./map-layouts";
import type { CleanSector } from "./neva-contract";
import type { Profile } from "./types";

const BRIDGE = { x: -116, z: 121 };
const FINISH = { x: 44, z: 145 };
const WEST_TURN: CleanSector = {
  name: "Съезд с западного моста",
  entry: { x: -116, z: 136, dx: 0, dz: 1, halfWidth: 5 },
  corner: { x: -116, z: 145 },
  exit: { x: -102, z: 145, dx: 1, dz: 0, halfWidth: 5.3 },
};

export const BRIDGE_RIM = { id: "icebreaker", name: "Ледорез", minCargo: 99 } as const;

export function awardBridgeRim(profile: Profile, cleanSector: boolean, cargo: number): boolean {
  if (profile.neva.bridgeRim || !cleanSector || !(cargo >= BRIDGE_RIM.minCargo)) return false;
  profile.neva.bridgeRim = true;
  return true;
}

export const PETERBURG_DELIVERY = {
  id: "west-bridge", start: { x: -64, z: 58, heading: -Math.PI / 2 },
  detail: "Пересеки западный мост. На съезде можно взять премию за чистый занос, а на набережной береги груз от луж.",
  reward: scaleMoney(640), sectorBonus: scaleMoney(160), timeLimit: 72, distance: 296, trafficSeed: 86301,
  stops: [BRIDGE, FINISH], labels: ["Западный мост", "Финиш на набережной"],
  line: [{ x: -116, z: 58 }, BRIDGE, { x: -116, z: 136 }, { x: -116, z: 138 }, { x: -115, z: 142 },
    { x: -112, z: 144 }, { x: -108, z: 145 }, { x: -100, z: 145 }, FINISH],
  sector: WEST_TURN,
};

const ring = cityLayoutFor("spb").roads.find(({ id }) => id === "spb-palace-ring")!;
export const PETERBURG_DRIFT = {
  start: { x: 38, z: -16, heading: 0 },
  line: ring.points.slice(0, 13),
  trafficSeed: 86302,
  hint: "Набери скорость перед дворцовым кольцом. Веди машину по розовой дуге и распрями её у золотой линии.",
};

export const PETERBURG_FINAL = {
  recordKey: "career-embankment-loop-v1", name: "Кубок набережной · карьера", trafficSeed: 86303,
  hint: "Пять ворот вдоль внешнего кольца. Сбрось скорость к западному повороту у набережной.",
  gates: [{ x: 145, z: -96 }, { x: 119, z: 95 }, { x: -145, z: 67 }, { x: -145, z: -58 }],
  gateNames: ["Восточная дуга", "Набережная", "Западный поворот", "Южная прямая", "Финиш"],
};
