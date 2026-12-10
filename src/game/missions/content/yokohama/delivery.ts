import type { RoadPath } from "../../../map-layouts";
import type { SeasonCard } from "../../season-entry";
import type { DeliveryRules, DeliveryStop, ShowZone } from "../../types";
import { gate, berth, boulevard, displayArc, displayBypass, frameBay, frameOrigin, frameRoad,
  intake, overpass, terminal, transfer } from "./layout";
import { YOKOHAMA_RECIPIENTS, YOKOHAMA_RU } from "./ru";

const portBranches = [
  gate("y-port-boulevard", boulevard, 3, 0.53, ["y-port-invoice"]),
  gate("y-port-terminal", terminal, 2, 0.55, ["y-port-invoice"]),
];
const invitationGates = [
  ...portBranches,
  gate("y-port-invoice", transfer, 0, 0.65, ["y-show-entry", "y-apron-bypass"]),
  gate("y-show-entry", displayArc, 0, 0.78, ["y-show-exit"], { halfWidth: 3.5 }),
  gate("y-show-exit", displayArc, 2, 0.86, ["y-pier-bay"], { halfWidth: 3.7 }),
  gate("y-apron-bypass", displayBypass, 1, 0.45, ["y-pier-bay"]),
  gate("y-pier-bay", berth, 0, 0.70, []),
];
const bypassGates = invitationGates.filter(g => !g.id.startsWith("y-show-"))
  .map(g => ({ ...g, successors: g.successors.filter(id => id !== "y-show-entry") }));
const show: ShowZone = {
  id: "y-terminal-show", payer: "terminal", observerProtected: true,
  entryGate: "y-show-entry", exitGate: "y-show-exit",
  line: [invitationGates[3].center, ...displayArc.points.slice(1, 3), invitationGates[4].center],
  lateralTolerance: 4.5, minAngle: 10, maxAngle: 55, exitAngle: 14,
};
const frameGates = [
  gate("y-frame-dispatch", frameOrigin, 0, 0.53, ["y-assembly-overpass", "y-assembly-street"]),
  gate("y-assembly-overpass", overpass, 2, 0.48, ["y-assembly-bay"]),
  gate("y-assembly-street", frameRoad, 3, 0.48, ["y-assembly-bay"]),
  gate("y-assembly-bay", frameBay, 0, 0.60, []),
];

function stop(id: string, receiver: keyof typeof YOKOHAMA_RECIPIENTS, edge: RoadPath, x: number, z: number, required: string): DeliveryStop {
  return { id, recipient: YOKOHAMA_RECIPIENTS[receiver], holdSeconds: 0.7,
    bay: { x, z, radius: 4, layerId: edge.layerId ?? 0, edgeId: edge.id }, requiredGates: [required] };
}

const items = (minimum: number, cargo: readonly string[]) =>
  cargo.map(id => ({ id, required: true, value: 1, minimum }));
const pierOrder: DeliveryRules = { timeLimit: 95, base: 30000, minimumCargo: 0.9,
  items: items(0.9, ["y-station-supplies"]), showZones: [show],
  stops: [stop("y-power-station", "terminal", berth, -17, 119, "y-pier-bay")] };
const permitOrder: DeliveryRules = { timeLimit: 85, base: 30000, minimumCargo: 0.9,
  items: items(0.9, ["y-protected-frames", "y-work-permits"]), showZones: [],
  stops: [stop("y-frame-desk", "forms", frameOrigin, -156, 1, "y-frame-dispatch"),
    stop("y-permit-bay", "workshop", frameBay, -51, 117, "y-assembly-bay")] };
const craneOrder: DeliveryRules = { timeLimit: 85, base: 30000, minimumCargo: 0.94,
  items: items(0.94, ["y-stage-fasteners", "y-spare-cable"]), showZones: [],
  stops: [stop("y-crane-table", "crane", berth, -17, 114, "y-pier-bay")] };
const pierRoute = {
  spawn: { x: -180, z: -128, heading: Math.PI / 2 }, trafficSeed: 865001,
  firstGates: ["y-port-terminal", "y-port-boulevard"], gates: invitationGates,
  crossingAlternatives: { level: "y-port-terminal", bypass: "y-port-boulevard", bypassEdge: boulevard.id },
  wrongWayCorridor: { edgeId: boulevard.id, start: { x: -150, z: -81 }, end: { x: -150, z: -55 }, trafficSide: "left" as const },
};
const frameRoute = { spawn: { x: -170, z: -1, heading: 1.4 }, trafficSeed: 865002, firstGates: ["y-frame-dispatch"], gates: frameGates };
const craneRoute = { ...pierRoute, trafficSeed: 865004, gates: bypassGates };

function delivery(id: keyof typeof YOKOHAMA_RU, route: Omit<SeasonCard["route"], "mapId">, rules: DeliveryRules): SeasonCard {
  const [title, description] = YOKOHAMA_RU[id];
  const story = id.startsWith("Y");
  return { title, description, route: { ...route, mapId: "yokohama" },
    mission: { missionId: id, family: "delivery", routeVersion: 1, rulesVersion: 1, rules },
    launch: story ? "story" : "free", rewardKey: story ? `story:${id}` : undefined, timeOfDay: "day" };
}

export const YOKOHAMA_DELIVERIES = [
  delivery("Y01", pierRoute, pierOrder),
  delivery("Y02", frameRoute, permitOrder),
  delivery("Y04", craneRoute, craneOrder),
];

const ordinaryPier = { ...pierOrder, showZones: [] };
const directPier = { ...pierRoute, gates: bypassGates };
const main = { firstGates: ["y-port-boulevard"], crossingAlternatives: undefined };
const frameBranch = (branch: string) => frameGates.map(g => g.id === "y-frame-dispatch" ? { ...g, successors: [branch] } : g);
export const YOKOHAMA_FREE = [
  delivery("FW-Y-OA", { ...directPier, ...main, trafficSeed: 865101 }, ordinaryPier),
  delivery("FW-Y-OB", { ...directPier, trafficSeed: 865102 }, ordinaryPier),
  delivery("FW-Y-FA", { ...craneRoute, ...main, trafficSeed: 865103 }, craneOrder),
  delivery("FW-Y-FB", { ...craneRoute, trafficSeed: 865104 }, craneOrder),
  delivery("FW-Y-MA", { ...frameRoute, gates: frameBranch("y-assembly-overpass"), trafficSeed: 865105 }, permitOrder),
  delivery("FW-Y-MB", { ...frameRoute, gates: frameBranch("y-assembly-street"), trafficSeed: 865106 }, permitOrder),
  delivery("FW-Y-SA", { ...pierRoute, ...main, trafficSeed: 865107 }, pierOrder),
  delivery("FW-Y-SB", { ...pierRoute, trafficSeed: 865108 }, pierOrder),
];
