import type { SeasonCard } from "../../season-entry";
import type { DeliveryRules, DeliveryStop } from "../../types";
import { K01_ROUTE, KRASNODAR_LAYOUT, krasnodarGate } from "./layout";
import { KRASNODAR_RECIPIENTS, KRASNODAR_RU } from "./ru";

const roads = KRASNODAR_LAYOUT.roads;
const road = (id: string) => {
  const match = roads.find(candidate => candidate.id === id);
  if (!match) throw new Error(`Missing Krasnodar road: ${id}`);
  return match;
};

const avenue = road("k-avenue-signal");
const shop = road("k-timur-yard");
const bypass = road("k-shop-bypass");
const market = road("k-market-street");
const bayRoad = road("k-bakery-bay");
const approach = road("k-bakery-junction");
const yard = road("k-yard-turn");

const k02Gates = [
  krasnodarGate("k02-avenue", avenue, 2, 0.55, ["k02-split"]),
  krasnodarGate("k02-yard", yard, 9, 0.25, ["k02-yard-link"]),
  krasnodarGate("k02-yard-link", yard, 19, 0.7, ["k02-market-link"]),
  // The return along the avenue approaches the workshop from the north.
  { ...krasnodarGate("k02-market-link", avenue, 3, 0.87, ["k02-split"]),
    forwardXZ: { x: 0, z: -1 } },
  krasnodarGate("k02-split", shop, 0, 0.5, ["k02-show-entry", "k02-bypass"]),
  krasnodarGate("k02-show-entry", shop, 0, 0.78, ["k02-show-exit"], { halfWidth: 3.2 }),
  krasnodarGate("k02-show-exit", shop, 2, 0.43, ["k02-bay"], { halfWidth: 3.2 }),
  krasnodarGate("k02-bypass", bypass, 2, 0.65, ["k02-bay"]),
  krasnodarGate("k02-bay", shop, 2, 0.69, [], { halfWidth: 3.2 }),
];

const k04Gates = [
  krasnodarGate("k04-side-entry", market, 2, 0.78, ["k04-main-entry"]),
  krasnodarGate("k04-main-entry", approach, 6, 0.72, ["k04-main-bay"]),
  krasnodarGate("k04-main-bay", bayRoad, 0, 0.37, []),
];

function stop(id: string, receiver: keyof typeof KRASNODAR_RECIPIENTS, edgeId: string,
  x: number, z: number, requiredGate: string, radius = 4,
): DeliveryStop {
  return { id, recipient: KRASNODAR_RECIPIENTS[receiver], holdSeconds: 0.7,
    bay: { x, z, radius, edgeId, layerId: 0 }, requiredGates: [requiredGate] };
}

const bakery = { ...stop("bakery", "bakery", bayRoad.id, K01_ROUTE.bay.x, K01_ROUTE.bay.z, "k-bakery-bay"), bay: K01_ROUTE.bay };
const timur = stop("timur-shop", "timur", shop.id, 21, -16.5, "k02-bay", 3);
const side = stop("stage-side", "side", market.id, -12, 55, "k04-side-entry");
const main = stop("stage-main", "main", bayRoad.id, -106, 111, "k04-main-bay");

const show = {
  id: "k-shop-show", payer: "timur", observerProtected: true,
  entryGate: "k02-show-entry", exitGate: "k02-show-exit",
  line: [{ x: 6.94, z: -40 }, { x: 12, z: -40 }, { x: 21, z: -32 }, { x: 21, z: -24.26 }],
  lateralTolerance: 3.4, minAngle: 10, maxAngle: 55, exitAngle: 14,
};

function delivery(id: keyof typeof KRASNODAR_RU, route: Omit<SeasonCard["route"], "mapId">,
  rules: Omit<DeliveryRules, "items" | "showZones"> & { cargo: readonly string[]; showZones?: DeliveryRules["showZones"] },
): SeasonCard {
  const [title, description] = KRASNODAR_RU[id];
  const { cargo, showZones = [], ...deliveryRules } = rules;
  return { title, description, launch: "story", rewardKey: `story:${id}`,
    route: { ...route, mapId: "krasnodar" }, timeOfDay: "day",
    mission: { missionId: id, family: "delivery", routeVersion: 1, rulesVersion: 1,
      rules: { ...deliveryRules, showZones,
        items: cargo.map(cargoId => ({ id: cargoId, required: true, value: 1, minimum: rules.minimumCargo })) } },
  };
}

const k02Route = {
  spawn: K01_ROUTE.spawn, gates: k02Gates, firstGates: ["k02-avenue", "k02-yard"], trafficSeed: 861002,
  // Signed lane checks on the straight, clear of the junction and the workshop turn.
  wrongWayCorridor: { edgeId: avenue.id, start: { x: -11, z: -105 }, end: { x: -11, z: -56 } },
};
const k04Route = { spawn: { x: -76, z: 31, heading: 0.4 }, gates: k04Gates, firstGates: ["k04-side-entry"], trafficSeed: 861004 };
const k01Rules = { timeLimit: 75, minimumCargo: 0.85, base: 10000, cargo: ["bakery-crates"], stops: [bakery] };
const k02Rules = { timeLimit: 85, minimumCargo: 0.9, base: 10000, cargo: ["bearings"], stops: [timur], showZones: [show] };
const k04Rules = { timeLimit: 95, minimumCargo: 0.85, base: 10000, cargo: ["stage-stands", "stage-cables"], stops: [side, main] };

export const KRASNODAR_DELIVERIES = [
  delivery("K01", K01_ROUTE, k01Rules),
  delivery("K02", k02Route, k02Rules),
  delivery("K04", k04Route, k04Rules),
];

const bypassOnly = k02Gates.filter(gate => !gate.id.startsWith("k02-show-"))
  .map(gate => ({ ...gate, successors: gate.successors.filter(id => id !== "k02-show-entry") }));
const reverseStages = k04Gates.map(gate => ({ ...gate,
  successors: gate.id === "k04-main-bay" ? ["k04-side-entry"] : gate.id === "k04-side-entry" ? [] : gate.successors,
}));

export const KRASNODAR_FREE = [
  delivery("FW-K-OA", { ...K01_ROUTE, firstGates: ["k-yard-turn"], trafficSeed: 861101 }, k01Rules),
  delivery("FW-K-OB", { ...K01_ROUTE, firstGates: ["k-avenue-signal"], trafficSeed: 861102 }, k01Rules),
  delivery("FW-K-FA", { ...k02Route, gates: bypassOnly, firstGates: ["k02-avenue"], trafficSeed: 861103 }, { ...k02Rules, showZones: [] }),
  delivery("FW-K-FB", { ...k02Route, gates: bypassOnly, firstGates: ["k02-yard"], trafficSeed: 861104 }, { ...k02Rules, showZones: [] }),
  delivery("FW-K-MA", { ...k04Route, trafficSeed: 861105 }, k04Rules),
  delivery("FW-K-MB", { ...k04Route, spawn: { x: -82, z: 30, heading: -0.5 },
    gates: reverseStages, firstGates: ["k04-main-entry"], trafficSeed: 861106 }, { ...k04Rules, stops: [main, side] }),
  delivery("FW-K-SA", { ...k02Route, firstGates: ["k02-avenue"], trafficSeed: 861107 }, k02Rules),
  delivery("FW-K-SB", { ...k02Route, firstGates: ["k02-yard"], trafficSeed: 861108 }, k02Rules),
];
