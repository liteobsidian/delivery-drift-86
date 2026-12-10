import type { RoadPath } from "../../../map-layouts";
import type { SeasonCard } from "../../season-entry";
import type { DeliveryRules, DeliveryStop, ShowZone } from "../../types";
import { gate, crossingRoad, invoices, marketBoulevard, marketLane, marketShow, marketYard,
  overpass, railDepot, showBypass, warehouseEntry, warehouseService, warehouseStreet, warehouseYard } from "./layout";
import { KAZAN_RECIPIENTS, KAZAN_RU } from "./ru";

const firstInvoice = "q01-first-invoice";
const marketRow = "q01-market-row";
const wideStreet = "q01-wide-street";
const showEntry = "q01-show-entry";
const showExit = "q01-show-exit";
const courtyard = "q01-yard";
const yardBypass = "q01-yard-bypass";

const marketGates = [
  gate(marketRow, marketLane, 2, 0.7, [firstInvoice]),
  gate(wideStreet, marketBoulevard, 2, 0.72, [firstInvoice]),
  gate(firstInvoice, invoices, 0, 0.64, [showEntry, yardBypass]),
  gate(showEntry, marketShow, 0, 0.58, [showExit]),
  gate(showExit, marketShow, 3, 0.62, [courtyard]),
  gate(yardBypass, showBypass, 1, 0.47, [courtyard]),
  gate(courtyard, marketYard, 0, 0.72, []),
];
const show: ShowZone = {
  id: "q-market-show", payer: "tailor", observerProtected: true, entryGate: showEntry, exitGate: showExit,
  line: [marketGates[3].center, ...marketShow.points.slice(1, 4), marketGates[4].center],
  lateralTolerance: 4.5, minAngle: 10, maxAngle: 55, exitAngle: 14,
};

const crossingExit = "q02-crossing-exit";
const overpassExit = "q02-overpass-exit";
const workshopBay = "q02-workshop-bay";
const railGates = [
  gate(crossingExit, crossingRoad, 3, 0.55, [workshopBay]),
  gate(overpassExit, overpass, 7, 0.62, [workshopBay]),
  gate(workshopBay, railDepot, 0, 0.69, []),
];

const dispatch = "q04-dispatch";
const serviceEntry = "q04-sector-entry";
const serviceEnd = "q04-sector-exit";
const ordinaryEntry = "q04-market-entry";
const warehouseBay = "q04-warehouse-bay";
const warehouseGates = [
  gate(dispatch, warehouseEntry, 0, 0.64, [serviceEntry, ordinaryEntry]),
  gate(serviceEntry, warehouseService, 0, 0.62, [serviceEnd]),
  gate(serviceEnd, warehouseService, 5, 0.54, [warehouseBay]),
  gate(ordinaryEntry, warehouseStreet, 1, 0.6, [warehouseBay]),
  gate(warehouseBay, warehouseYard, 0, 0.72, []),
];

function stop(id: string, recipient: keyof typeof KAZAN_RECIPIENTS, edge: RoadPath, x: number, z: number,
  requiredGate: string, holdSeconds = 0.7,
): DeliveryStop {
  return { id, recipient: KAZAN_RECIPIENTS[recipient], holdSeconds, bay: { x, z, radius: 4, layerId: 0, edgeId: edge.id },
    requiredGates: [requiredGate] };
}

const q01Rules = {
  base: 11000, minimumCargo: 0.85, timeLimit: 90, showZones: [show],
  stops: [
    stop("q-market-invoice-one", "market", invoices, -42, -70, firstInvoice),
    stop("q-market-invoice-two", "tailor", marketYard, 12, -0.5, courtyard),
  ],
  items: ["q-cotton", "q-linen"].map(id => ({ id, required: true, value: 1, minimum: 0.85 })),
};
const q02Rules = {
  base: 12000, minimumCargo: 0.92, timeLimit: 100, showZones: [],
  stops: [stop("q-workshop-invoice", "timur", railDepot, -68, 91, workshopBay)],
  items: [{ id: "q-sensors", required: true, value: 1, minimum: 0.92 }],
};
const q04Rules: DeliveryRules = {
  base: 13000, minimumCargo: 0.88, timeLimit: 65, showZones: [],
  stops: [
    stop("q-delivery-window", "warehouseDispatch", warehouseEntry, -129, 94, dispatch),
    stop("q-fasteners-invoice", "warehouse", warehouseYard, -25, 139, warehouseBay),
  ],
  items: [{ id: "q-fasteners", required: true, value: 1, minimum: 0.88 }],
  optionalSector: { id: "q-warehouse-22", title: "Двадцать две секунды · склад ателье",
    entryGate: serviceEntry, exitGate: serviceEnd, edgeId: warehouseService.id, timeLimit: 22, minimumCargo: 0.99 },
};

const marketRoute = { spawn: { x: -153, z: -134, heading: Math.PI / 2 }, gates: marketGates,
  firstGates: [marketRow, wideStreet], trafficSeed: 863001 };
const railRoute = { spawn: { x: -151, z: -43, heading: Math.PI / 2 }, gates: railGates,
  firstGates: [crossingExit, overpassExit], trafficSeed: 863002, crossingAlternatives: { level: crossingExit, bypass: overpassExit, bypassEdge: overpass.id } };
const warehouseRoute = { spawn: { x: -153, z: 94, heading: Math.PI / 2 }, gates: warehouseGates,
  firstGates: [dispatch], trafficSeed: 863004 };

function delivery(id: keyof typeof KAZAN_RU, route: Omit<SeasonCard["route"], "mapId">, rules: DeliveryRules): SeasonCard {
  const [title, description] = KAZAN_RU[id];
  const story = id.startsWith("Q");
  return { title, description, route: { ...route, mapId: "kazan" },
    mission: { missionId: id, family: "delivery", routeVersion: 1, rulesVersion: 1,
      rules: story ? { ...rules, base: 18000 } : rules },
    launch: story ? "story" : "free", rewardKey: story ? `story:${id}` : undefined, timeOfDay: "day" };
}

export const KAZAN_DELIVERIES = [
  delivery("Q01", marketRoute, q01Rules),
  delivery("Q02", railRoute, q02Rules),
  delivery("Q04", warehouseRoute, q04Rules),
];
const regular = { ...q01Rules, showZones: [] };
const direct = { ...marketRoute, gates: marketGates.filter(row => row.id !== showEntry && row.id !== showExit)
  .map(row => ({ ...row, successors: row.successors.filter(id => id !== showEntry) })) };
const { optionalSector: _, ...warehouseRules } = q04Rules;
const warehouseBranch = (branch: string) => warehouseGates.map(row =>
  row.id === dispatch ? { ...row, successors: [branch] } : row);

export const KAZAN_FREE = [
  delivery("FW-Q-OA", { ...direct, firstGates: [marketRow], trafficSeed: 863101 }, regular),
  delivery("FW-Q-OB", { ...direct, firstGates: [wideStreet], trafficSeed: 863102 }, regular),
  delivery("FW-Q-FA", { ...railRoute, firstGates: [crossingExit], trafficSeed: 863103 }, q02Rules),
  delivery("FW-Q-FB", { ...railRoute, firstGates: [overpassExit], trafficSeed: 863104 }, q02Rules),
  delivery("FW-Q-MA", { ...warehouseRoute, gates: warehouseBranch(ordinaryEntry), trafficSeed: 863105 }, warehouseRules),
  delivery("FW-Q-MB", { ...warehouseRoute, gates: warehouseBranch(serviceEntry), trafficSeed: 863106 }, warehouseRules),
  delivery("FW-Q-SA", { ...marketRoute, firstGates: [marketRow], trafficSeed: 863107 }, q01Rules),
  delivery("FW-Q-SB", { ...marketRoute, firstGates: [wideStreet], trafficSeed: 863108 }, q01Rules),
];
