import type { GateDef } from "../../gates";
import type { SeasonCard } from "../../season-entry";
import type { DeliveryRules, DeliveryStop } from "../../types";
import { SOCHI_ROADS as roads, sochiGate as gate } from "./layout";
import { SOCHI_RECIPIENTS as receivers, SOCHI_RU } from "./ru";

const spawn = { x: -153, z: 0, heading: Math.PI / 2 };
const techSpawn = { x: -151, z: 0, heading: Math.PI / 2 };

const s01 = [
  gate("s01-upper", roads.upper, 3, 0.45, ["s01-upper-link"]),
  gate("s01-upper-link", roads.techShortcut, 1, 0.55, ["s01-upper-approach"]),
  gate("s01-upper-approach", roads.tech, 2, 0.58, ["s01-bay"], { reverse: true }),
  gate("s01-lower", roads.lower, 2, 0.45, ["s01-lower-exit"]),
  gate("s01-lower-exit", roads.lower, 4, 0.57, ["s01-terrace"]),
  gate("s01-terrace", roads.terrace, 2, 0.56, ["s01-bay"]),
  gate("s01-bay", roads.terrace, 4, 0.44, []),
];
const s02 = [
  gate("s02-upper", roads.upper, 3, 0.48, ["s02-upper-exit"]),
  gate("s02-upper-exit", roads.upper, 6, 0.55, ["s02-dry"]),
  gate("s02-lower", roads.lower, 2, 0.55, ["s02-lower-exit"]),
  gate("s02-lower-exit", roads.lower, 4, 0.58, ["s02-dry"]),
  gate("s02-dry", roads.depot, 0, 0.58, ["s02-show-entry", "s02-bypass"]),
  gate("s02-show-entry", roads.show, 0, 0.65, ["s02-show-exit"], { halfWidth: 4.7 }),
  gate("s02-show-exit", roads.show, 4, 0.45, ["s02-bay"], { halfWidth: 4.7 }),
  gate("s02-bypass", roads.bypass, 1, 0.56, ["s02-bay"]),
  gate("s02-bay", roads.photoBay, 0, 0.49, []),
];
const s04 = [
  gate("s04-main", roads.lower, 2, 0.45, ["s04-main-exit"]),
  gate("s04-main-exit", roads.lower, 4, 0.58, ["s04-turn"]),
  gate("s04-turn", roads.terrace, 2, 0.56, ["s04-link"]),
  gate("s04-link", roads.tech, 1, 0.45, ["s04-bay"]),
  gate("s04-access", roads.upper, 3, 0.40, ["s04-shortcut"]),
  gate("s04-shortcut", roads.techAccess, 1, 0.62, ["s04-bay"]),
  gate("s04-bay", roads.tech, 4, 0.47, []),
];
// The narrow approach joins the upper access road exactly where it passes the final stop.
const techBay: DeliveryStop = {
  id: "technical-inlet", recipient: receivers.anya, holdSeconds: 2,
  bay: { x: -31, z: -72, edgeId: roads.tech.id, layerId: 0, radius: 2.8 },
  requiredGates: ["s04-bay"],
};
const kitchen: DeliveryStop = {
  id: "terrace-kitchen", recipient: receivers.kitchen, holdSeconds: 0.7,
  bay: { x: 87, z: -57, edgeId: roads.terrace.id, layerId: 0, radius: 4 },
  requiredGates: ["s01-bay"],
};
const photo: DeliveryStop = {
  id: "photo-bay", recipient: receivers.dasha, holdSeconds: 0.7,
  bay: { x: 87.5, z: 64, edgeId: roads.photoBay.id, layerId: 0, radius: 3.4 },
  requiredGates: ["s02-bay"],
};

const show: DeliveryRules["showZones"][number] = {
  id: "sochi-dry-apron-show", payer: "dasha", observerProtected: true,
  entryGate: "s02-show-entry", exitGate: "s02-show-exit",
  line: [s02.find(item => item.id === "s02-show-entry")!.center, ...roads.show.points.slice(1, -1),
    s02.find(item => item.id === "s02-show-exit")!.center],
  lateralTolerance: 4.7, minAngle: 10, maxAngle: 52, exitAngle: 14,
};

function delivery(id: string, seed: number, gates: readonly GateDef[], firstGates: readonly string[], stops: DeliveryStop[],
  timeLimit: number, minimumCargo: number, cargo: string[], showZones: DeliveryRules["showZones"] = [], start = spawn,
): SeasonCard {
  const [title, description] = SOCHI_RU[id];
  const story = !id.startsWith("FW-");
  return {
    title, description, timeOfDay: "day", launch: story ? "story" : "free", rewardKey: story ? `story:${id}` : undefined,
    route: { mapId: "sochi", spawn: start, trafficSeed: seed, gates, firstGates },
    mission: { missionId: id, family: "delivery", routeVersion: 1, rulesVersion: 1,
      rules: { timeLimit, base: 14000, minimumCargo, items: cargo.map(cargoId => ({
        id: cargoId, required: true, value: 1, minimum: minimumCargo,
      })), showZones, stops } },
  };
}

const water = ["kitchen-water-a", "kitchen-water-b"];
const cases = ["photo-camera-case", "photo-lighting-case"];
const consoleCargo = ["light-console"];

export const SOCHI_DELIVERIES = [
  delivery("S01", 862001, s01, ["s01-upper", "s01-lower"], [kitchen], 100, 0.8, water),
  delivery("S02", 862002, s02, ["s02-lower", "s02-upper"], [photo], 85, 0.95, cases, [show]),
  delivery("S04", 862004, s04, ["s04-main", "s04-access"], [techBay], 90, 0.92, consoleCargo, [], techSpawn),
];

const bypassOnly = s02.filter(item => item.id !== show.entryGate && item.id !== show.exitGate)
  .map(item => item.id === "s02-dry" ? { ...item, successors: ["s02-bypass"] } : item);

const upperAfterKitchen = gate("s04-after-kitchen", roads.terrace, 3, 0.45, ["s04-link"], { reverse: true });
const kitchenAfterTech = gate("s01-after-tech", roads.terrace, 3, 0.55, ["s01-bay"]);
const withSuccessor = (items: readonly GateDef[], id: string, successor: string) =>
  items.map(item => item.id === id ? { ...item, successors: [successor] } : item);

export const SOCHI_FREE = [
  delivery("FW-S-OA", 862101, s01, ["s01-upper"], [kitchen], 100, 0.8, water),
  delivery("FW-S-OB", 862102, s01, ["s01-lower"], [kitchen], 100, 0.8, water),
  delivery("FW-S-FA", 862103, bypassOnly, ["s02-upper"], [photo], 85, 0.95, cases),
  delivery("FW-S-FB", 862104, bypassOnly, ["s02-lower"], [photo], 85, 0.95, cases),
  delivery("FW-S-MA", 862105, [...withSuccessor(s01, "s01-bay", upperAfterKitchen.id), upperAfterKitchen,
    ...s04.filter(item => item.id === "s04-link" || item.id === "s04-bay")],
  ["s01-lower"], [kitchen, techBay], 125, 0.92, ["light-stands", ...consoleCargo]),
  delivery("FW-S-MB", 862106, [...withSuccessor(s04, "s04-bay", kitchenAfterTech.id), kitchenAfterTech, s01.at(-1)!],
  ["s04-main"], [techBay, kitchen], 125, 0.92, ["light-stands", ...consoleCargo]),
  delivery("FW-S-SA", 862107, s02, ["s02-upper"], [photo], 85, 0.95, cases, [show]),
  delivery("FW-S-SB", 862108, s02, ["s02-lower"], [photo], 85, 0.95, cases, [show]),
];
