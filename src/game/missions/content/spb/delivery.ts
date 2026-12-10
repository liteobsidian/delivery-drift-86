import type { GateDef } from "../../gates";
import type { SeasonCard } from "../../season-entry";
import type { DeliveryRules, DeliveryStop } from "../../types";
import type { RoadPath } from "../../../map-layouts";
import { SPB_ROADS as roads, spbGate as gate } from "./layout";
import { SPB_RECIPIENTS as recipients, SPB_RU } from "./ru";

const showEntry = gate("p01-show-entry", roads.show, 0, 0.58, ["p01-show-exit"], { halfWidth: 4.7 });
const showExit = gate("p01-show-exit", roads.show, 4, 0.46, ["p01-bay"], { halfWidth: 4.7 });
const crossing = { level: "p01-west", bypass: "p01-fixed", bypassEdge: roads.bypass.id };
const p01Gates = [
  gate("p01-west", roads.bridge, 0, 0.32, ["p01-west-exit"]),
  gate("p01-west-exit", roads.northRamp, 2, 0.52, ["p01-merge"]),
  gate("p01-fixed", roads.bypass, 3, 0.52, ["p01-fixed-exit"]),
  gate("p01-fixed-exit", roads.bypass, 8, 0.64, ["p01-merge"]),
  gate("p01-merge", roads.quay, 1, 0.4, [showEntry.id, "p01-back-door"]),
  showEntry, showExit,
  gate("p01-back-door", roads.showBypass, 1, 0.67, ["p01-bay"]),
  gate("p01-bay", roads.carpenter, 0, 0.49, []),
];
const p02Gates = [
  gate("p02-palace", roads.palaceStreet, 1, 0.52, ["p02-palace-exit"]),
  gate("p02-palace-exit", roads.palaceStreet, 4, 0.58, ["p02-printer"]),
  gate("p02-quay", roads.printQuay, 1, 0.54, ["p02-quay-exit"]),
  gate("p02-quay-exit", roads.printQuay, 5, 0.55, ["p02-printer"]),
  gate("p02-printer", roads.printStops, 0, 0.42, ["p02-organizer"]),
  gate("p02-organizer", roads.printOrganizer, 0, 0.45, []),
];
const quaySelector = "p04-quay-choice";
const p04Gates = [
  gate("p04-yard-choice", roads.stageYard, 0, 0.51, ["p04-stands"]),
  gate("p04-stands", roads.stageYard, 2, 0.55, ["p04-passes"]),
  gate("p04-passes", roads.stageYard, 4, 0.62, []),
  gate(quaySelector, roads.stageQuay, 0, 0.47, ["p04-quay-bay"]),
  gate("p04-quay-bay", roads.stageQuay, 4, 0.56, []),
];

function stop(id: string, receiver: keyof typeof recipients, edge: RoadPath, x: number, z: number, required: string, hold = 0.85): DeliveryStop {
  return { id, recipient: recipients[receiver], bay: { x, z, radius: 3.8, edgeId: edge.id, layerId: edge.layerId ?? 0 },
    holdSeconds: hold, requiredGates: [required] };
}

const woodBay = stop("carpenter-bay", "carpenter", roads.carpenter, -43.5, 134, "p01-bay");
const printer = stop("print-shop-signed", "printer", roads.printStops, -91, 124, "p02-printer", 1.15);
const organizer = stop("organizer-signed-copy", "lera", roads.printOrganizer, -48, 168.2, "p02-organizer", 1.15);
const stands = stop("stage-stands-bay", "stageStands", roads.stageYard, 56, -94, "p04-stands");
const passes = stop("sealed-passes-bay", "stagePasses", roads.stageYard, 23, -88, "p04-passes", 1.15);
const stageQuay = stop("stage-quay-door", "stageQuay", roads.stageQuay, 119.85, -82, "p04-quay-bay", 1.2);

const display: DeliveryRules["showZones"][number] = {
  id: "spb-carpenter-approved-show", payer: "carpenter", observerProtected: true,
  entryGate: showEntry.id, exitGate: showExit.id, line: [showEntry.center, ...roads.show.points.slice(1, -1), showExit.center],
  lateralTolerance: 4.8, minAngle: 10, maxAngle: 53, exitAngle: 15,
};
const cleanLine = p01Gates.filter(item => item.id !== showEntry.id && item.id !== showExit.id)
  .map(item => item.id === "p01-merge" ? { ...item, successors: ["p01-back-door"] } : item);

const p01Route = {
  spawn: { x: -112, z: -129, heading: 0 }, trafficSeed: 864001, gates: p01Gates,
  firstGates: [crossing.level, crossing.bypass], crossingAlternatives: crossing,
};
const p02Route = {
  spawn: { x: -194, z: 71, heading: Math.PI / 2 }, trafficSeed: 864002, gates: p02Gates, firstGates: ["p02-palace", "p02-quay"],
};
const p04Route = {
  spawn: { x: 27, z: -153, heading: Math.PI / 2 }, trafficSeed: 864004, gates: p04Gates, firstGates: ["p04-yard-choice", quaySelector],
};
function rules(timeLimit: number, minimumCargo: number, stops: DeliveryStop[], cargo: string[], showZones: DeliveryRules["showZones"] = []): DeliveryRules {
  return { base: 24000, timeLimit, minimumCargo, stops, showZones,
    items: cargo.map(id => ({ id, required: true, minimum: minimumCargo, value: 1 })) };
}
const wood = rules(90, 0.85, [woodBay], ["carpenter-fittings", "wooden-crate"], [display]);
const prints = rules(105, 0.96, [printer, organizer], ["approved-prints", "sealed-release-form"]);
const stage = rules(95, 0.92, [stands, passes], ["stage-stands", "sealed-passes"]);

function card(id: string, route: Omit<SeasonCard["route"], "mapId">, definition: DeliveryRules): SeasonCard {
  const [title, description] = SPB_RU[id];
  const story = !id.startsWith("FW-");
  return { title, description, timeOfDay: "day", launch: story ? "story" : "free", rewardKey: story ? `story:${id}` : undefined,
    mission: { missionId: id, family: "delivery", routeVersion: 1, rulesVersion: 1, rules: definition },
    route: { ...route, mapId: "spb" } };
}

export const SPB_DELIVERIES = [
  card("P01", p01Route, wood),
  card("P02", p02Route, prints),
  card("P04", p04Route, { ...stage, routeStops: { selectorGate: quaySelector, stops: [stageQuay] } }),
];

const rearGates: GateDef[] = [
  gate("p04-rear-passes", roads.stageYard, 3, 0.31, ["p04-rear-stands"], { reverse: true }),
  gate("p04-rear-stands", roads.stageYard, 2, 0.68, [], { reverse: true }),
];
const rearStops = [
  { ...passes, bay: { ...passes.bay, x: 51.5, z: -92.5 }, requiredGates: ["p04-rear-passes"] },
  { ...stands, bay: { ...stands.bay, x: 61.5, z: -104.4 }, requiredGates: ["p04-rear-stands"] },
];
export const SPB_FREE = [
  card("FW-P-OA", { ...p01Route, firstGates: [crossing.level], gates: cleanLine, trafficSeed: 864101 }, { ...wood, showZones: [] }),
  card("FW-P-OB", { ...p01Route, firstGates: [crossing.bypass], gates: cleanLine, trafficSeed: 864102 }, { ...wood, showZones: [] }),
  card("FW-P-FA", { ...p02Route, firstGates: ["p02-palace"], trafficSeed: 864103 }, prints),
  card("FW-P-FB", { ...p02Route, firstGates: ["p02-quay"], trafficSeed: 864104 }, prints),
  card("FW-P-MA", { ...p04Route, firstGates: ["p04-yard-choice"], trafficSeed: 864105 }, stage),
  card("FW-P-MB", { ...p04Route, spawn: { x: 21, z: -88, heading: Math.PI / 2 }, firstGates: [rearGates[0].id],
    trafficSeed: 864106, gates: rearGates }, { ...stage, stops: rearStops }),
  card("FW-P-SA", { ...p01Route, firstGates: [crossing.level], trafficSeed: 864107 }, wood),
  card("FW-P-SB", { ...p01Route, firstGates: [crossing.bypass], trafficSeed: 864108 }, wood),
];
