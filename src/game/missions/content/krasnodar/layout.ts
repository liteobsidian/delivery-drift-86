import type { CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";
import { compileCity } from "../../../city-plan";
import plan from "./city.json";

const city = compileCity(plan);
export const KRASNODAR_LAYOUT = city.layout;
const { origin, yard, avenue, approach, bayRoad, shop, partsBypass, connector, venueTurnaround, sprint, tandem, bypass, finalCorridor } = city.roads;

export function krasnodarGate(
  id: string, road: RoadPath, segment: number, fraction: number, successors: readonly string[],
  options: { offset?: number; halfWidth?: number; probe?: "center" | "nose" } = {},
): GateDef {
  const a = road.points[segment], b = road.points[segment + 1];
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (b.x - a.x) / length, z = (b.z - a.z) / length;
  const offset = options.offset ?? 0;
  const fromHeight = road.elevations?.[segment] ?? 0;
  const toHeight = road.elevations?.[segment + 1] ?? 0;
  const height = fromHeight + (toHeight - fromHeight) * fraction;
  return {
    id, center: { x: a.x + (b.x - a.x) * fraction + z * offset, y: height, z: a.z + (b.z - a.z) * fraction - x * offset },
    forwardXZ: { x, z }, halfWidth: options.halfWidth ?? road.width / 2 - 0.8,
    allowedEdges: [road.id], layerId: road.layerId ?? 0, heightBand: [height - (options.probe === "nose" && road.elevations ? 0.22 : 0.08), height + 0.55], successors, probe: options.probe,
  };
}

export const K01_COBBLES = { x: -118, z: 1, w: 17, h: 8 };

export const K01_ROUTE = {
  spawn: { x: -135, z: -136, heading: Math.PI / 2 },
  firstGates: ["k-yard-turn", "k-avenue-signal"],
  gates: [
    krasnodarGate("k-yard-turn", yard, 7, 0.25, ["k-yard-exit"]),
    krasnodarGate("k-yard-exit", yard, 17, 0.45, ["k-bakery-junction"]),
    krasnodarGate("k-avenue-signal", avenue, 3, 0.40, ["k-avenue-exit"]),
    krasnodarGate("k-avenue-exit", avenue, 6, 0.55, ["k-bakery-junction"]),
    krasnodarGate("k-bakery-junction", approach, 0, 0.65, ["k-bakery-bay"]),
    krasnodarGate("k-bakery-bay", bayRoad, 0, 0.45, []),
  ],
  bay: { x: -94, z: 111, radius: 4, layerId: 0, edgeId: bayRoad.id },
  routes: [[origin, yard, approach, bayRoad], [origin, avenue, approach, bayRoad]],
  trafficSeed: 861001,
};

export const K03_ROUTE = {
  playerSpawn: { x: 35, z: -141, heading: 0 },
  rivalSpawn: { x: 43, z: -141, heading: 0 },
  playerStart: "k03-start-player",
  rivalStart: "k03-start-rival",
  merge: "k03-merge",
  gates: [
    krasnodarGate("k03-start-player", sprint, 0, 0.62, ["k03-merge"], { offset: -4, halfWidth: 3.9, probe: "nose" }),
    krasnodarGate("k03-start-rival", sprint, 0, 0.62, ["k03-merge"], { offset: 4, halfWidth: 3.9, probe: "nose" }),
    krasnodarGate("k03-merge", sprint, 1, 0.56, ["k03-g1"]),
    krasnodarGate("k03-g1", sprint, 7, 0.5, ["k03-g2"]),
    krasnodarGate("k03-g2", sprint, 13, 0.6, ["k03-g3"]),
    krasnodarGate("k03-g3", sprint, 17, 0.60, ["k03-finish"]),
    krasnodarGate("k03-finish", sprint, 19, 0.77, [], { probe: "nose" }),
  ],
  line: sprint.points,
};

export const K05_ROUTE = {
  playerSpawn: { x: 20, z: 72, heading: Math.PI / 2 },
  rivalSpawn: { x: 12, z: 72, heading: Math.PI / 2 },
  firstGates: ["k05-grid"],
  gates: [
    krasnodarGate("k05-grid", tandem, 1, 0.25, ["k05-arc-a-entry"], { probe: "nose" }),
    krasnodarGate("k05-arc-a-entry", tandem, 1, 0.90, ["k05-arc-a-inner"]),
    krasnodarGate("k05-arc-a-inner", tandem, 4, 0.50, ["k05-arc-a-exit"]),
    krasnodarGate("k05-arc-a-exit", tandem, 6, 0.15, ["k05-transition"]),
    krasnodarGate("k05-transition", tandem, 6, 0.50, ["k05-arc-b-entry"]),
    krasnodarGate("k05-arc-b-entry", tandem, 6, 0.85, ["k05-arc-b-outer"]),
    krasnodarGate("k05-arc-b-outer", tandem, 8, 0.60, ["k05-arc-b-exit"]),
    krasnodarGate("k05-arc-b-exit", tandem, 10, 0.80, ["k05-finish"]),
    krasnodarGate("k05-finish", tandem, 11, 0.67, [], { probe: "nose" }),
  ],
  line: tandem.points,
  arcs: [
    { entry: "k05-arc-a-entry", apex: "k05-arc-a-inner", exit: "k05-arc-a-exit" },
    { entry: "k05-arc-b-entry", apex: "k05-arc-b-outer", exit: "k05-arc-b-exit" },
  ],
};


export const K06_ROUTE = {
  playerSpawn: { x: 150, z: -49, heading: 0 },
  rivalSpawn: { x: 158, z: -49, heading: 0 },
  playerStart: "k06-start-player",
  rivalStart: "k06-start-rival",
  merge: "k06-split-rise",
  gates: [
    krasnodarGate("k06-start-player", finalCorridor, 0, 0.63, ["k06-split-rise"], { offset: -4, halfWidth: 3.9, probe: "nose" }),
    krasnodarGate("k06-start-rival", finalCorridor, 0, 0.63, ["k06-split-rise"], { offset: 4, halfWidth: 3.9, probe: "nose" }),
    krasnodarGate("k06-split-rise", finalCorridor, 13, 0.60, ["k06-split-return"]),
    krasnodarGate("k06-split-return", finalCorridor, 22, 0.50, ["k06-finish"]),
    krasnodarGate("k06-finish", finalCorridor, 29, 0.35, [], { probe: "nose" }),
  ],
  line: finalCorridor.points,
};
