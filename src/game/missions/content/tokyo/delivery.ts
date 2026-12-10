import type { RoadPath } from "../../../map-layouts";
import type { SeasonCard } from "../../season-entry";
import type { DeliveryRules, DeliveryStop, ShowZone } from "../../types";
import { gate, helmetBay, helmetHigh, helmetLow, helmetStart, lightAvenue, lightOrigin, lightPocket, lightService,
  odaibaOrigin, shopApproach, shopBypass, shoppingAvenue, shoppingLanes, shopPocket, shopShow } from "./layout";
import { TOKYO_RECIPIENTS, TOKYO_RU } from "./ru";

const side = "t01-side-streets";
const avenue = "t01-main-street";
const turn = "t01-shop-turn";
const showEntry = "t01-show-entry";
const showExit = "t01-show-exit";
const shopSkip = "t01-shop-bypass";
const shopFinal = "t01-shop-bay";
const shoppingGates = [
  gate("t01-dispatch", odaibaOrigin, 0, 0.63, [side, avenue]),
  gate(side, shoppingLanes, 2, 0.52, [turn]),
  gate(avenue, shoppingAvenue, 2, 0.62, [turn]),
  gate(turn, shopApproach, 1, 0.72, [showEntry, shopSkip]),
  gate(showEntry, shopShow, 0, 0.56, [showExit]),
  gate(showExit, shopShow, 3, 0.57, [shopFinal]),
  gate(shopSkip, shopBypass, 1, 0.6, [shopFinal]),
  gate(shopFinal, shopPocket, 0, 0.55, []),
];
const show: ShowZone = {
  id: "t-shop-show", payer: "shop", observerProtected: true, entryGate: showEntry, exitGate: showExit,
  line: [shoppingGates[4].center, ...shopShow.points.slice(1, 4), shoppingGates[5].center],
  lateralTolerance: 4.7, minAngle: 10, maxAngle: 55, exitAngle: 14,
};

const upper = "t02-upper-narrow";
const lower = "t02-collector";
const helmets = "t02-correct-bay";
const helmetGates = [
  gate("t02-dispatch", helmetStart, 0, 0.72, [upper, lower]),
  gate(upper, helmetHigh, 3, 0.63, [helmets], { halfWidth: 4.7 }),
  gate(lower, helmetLow, 5, 0.43, [helmets]),
  gate(helmets, helmetBay, 0, 0.61, []),
];

const dispatch = "t04-initial-check";
const service = "t04-pull-forward";
const back = "t04-reverse-pocket";
const openApproach = "t04-open-pull-in";
const lightFinal = "t04-final-bay";
const lightGates = [
  gate(dispatch, lightOrigin, 0, 0.78, [service, openApproach]),
  gate(service, lightService, 1, 0.64, [back]),
  gate(back, lightPocket, 0, 0.72, [lightFinal], { gear: "reverse" }),
  gate(openApproach, lightAvenue, 2, 0.60, [lightFinal]),
  gate(lightFinal, lightPocket, 0, 0.95, []),
];

function stop(id: string, receiver: keyof typeof TOKYO_RECIPIENTS, path: RoadPath, x: number, z: number,
  requiredGate: string, holdSeconds = 0.7,
): DeliveryStop {
  return { id, recipient: TOKYO_RECIPIENTS[receiver], holdSeconds, bay: { x, z, radius: 3.8, layerId: 0, edgeId: path.id },
    requiredGates: [requiredGate] };
}

function deliveryRules(
  timeLimit: number, minimumCargo: number, cargo: string[], stops: DeliveryStop[], showZones: ShowZone[] = [],
): DeliveryRules {
  return { base: 38000, timeLimit, minimumCargo, items: cargo.map(id => ({ id, required: true, value: 1, minimum: minimumCargo })),
    stops, showZones };
}

const t01Rules = deliveryRules(80, 0.90, ["t-packaging"], [
  stop("t-shop-order", "shop", shopPocket, -123, -16, shopFinal),
], [show]);
const t02Rules = deliveryRules(80, 0.96, ["t-helmets", "t-comms"], [
  stop("t-equipment-box", "helmet", helmetBay, 145, -28, helmets),
]);
const t04Rules = deliveryRules(105, 0.95, ["t-light-stage", "t-light-spare"], [
  stop("t-light-first-check", "lightCheck", lightOrigin, -183, 47, dispatch),
  stop("t-light-handoff", "lightDesk", lightPocket, -183, 104, lightFinal, 1),
]);

const t01Route = { spawn: { x: -183, z: -161, heading: Math.PI / 2 },
  gates: shoppingGates, firstGates: ["t01-dispatch"], trafficSeed: 866001 };
const t02Route = { spawn: { x: 129, z: -171, heading: Math.PI / 2 },
  gates: helmetGates, firstGates: ["t02-dispatch"], trafficSeed: 866002 };
const t04Route = { spawn: { x: -183, z: 24, heading: 0 },
  gates: lightGates, firstGates: [dispatch], trafficSeed: 866004 };

function delivery(id: keyof typeof TOKYO_RU, route: Omit<SeasonCard["route"], "mapId">, rules: DeliveryRules): SeasonCard {
  const [title, description] = TOKYO_RU[id];
  const story = id.startsWith("T");
  return { title, description, route: { ...route, mapId: "tokyo" },
    mission: { missionId: id, family: "delivery", routeVersion: 1, rulesVersion: 1, rules },
    launch: story ? "story" : "free", rewardKey: story ? `story:${id}` : undefined, timeOfDay: "day" };
}

export const TOKYO_DELIVERIES = [
  delivery("T01", t01Route, t01Rules),
  delivery("T02", t02Route, t02Rules),
  delivery("T04", t04Route, t04Rules),
];
const restrict = (route: typeof t01Route, successor: string, trafficSeed: number, includeShow = true) => ({
  ...route, trafficSeed,
  gates: route.gates.filter(gate => includeShow || gate.id !== showEntry && gate.id !== showExit)
    .map(gate => ({ ...gate, successors: gate.id === route.firstGates[0] ? [successor]
      : includeShow ? gate.successors : gate.successors.filter(id => id !== showEntry) })),
});
const ordinary = { ...t01Rules, showZones: [] };
export const TOKYO_FREE = [
  delivery("FW-T-OA", restrict(t01Route, side, 866101, false), ordinary),
  delivery("FW-T-OB", restrict(t01Route, avenue, 866102, false), ordinary),
  delivery("FW-T-FA", restrict(t02Route, upper, 866103), t02Rules),
  delivery("FW-T-FB", restrict(t02Route, lower, 866104), t02Rules),
  delivery("FW-T-MA", restrict(t04Route, openApproach, 866105), t04Rules),
  delivery("FW-T-MB", restrict(t04Route, service, 866106), t04Rules),
  delivery("FW-T-SA", restrict(t01Route, side, 866107), t01Rules),
  delivery("FW-T-SB", restrict(t01Route, avenue, 866108), t01Rules),
];
