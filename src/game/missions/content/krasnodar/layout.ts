import type { CityLayout, CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";

const point = (x: number, z: number): CityPoint => ({ x, z });
const path = (id: string, width: number, coords: readonly (readonly [number, number])[]): RoadPath => ({
  id, width, points: coords.map(([x, z]) => point(x, z)),
});

const origin = path("k-bakery-origin", 14, [[-143, -136], [-86, -136]]);
const yard: RoadPath = {
  ...path("k-yard-turn", 11, [
    [-86, -136], [-71, -134], [-66, -121], [-66, -114], [-66, -112], [-66, -110], [-66, -102],
    [-66, -97], [-66, -95], [-66, -93], [-66, -80], [-71, -64], [-96, -61], [-124, -61],
    [-137, -54], [-138, -15], [-135, -5], [-123, 1], [-94, 1], [-83, 8], [-79, 24],
  ]),
  elevations: [0, 0, 0, 0, 0.13, 0, 0, 0, 0.16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};
const avenue = path("k-avenue-signal", 16, [
  [-86, -136], [-29, -136], [-16, -131], [-11, -117], [-11, -12], [-14, 8], [-27, 21], [-49, 24], [-79, 24],
]);
const approach = path("k-bakery-junction", 15, [
  [-79, 24], [-85, 37], [-102, 44], [-137, 44], [-149, 51], [-151, 92], [-146, 104], [-133, 111],
]);
const bayRoad = path("k-bakery-bay", 17, [[-133, 111], [-96, 111], [-68, 111], [-54, 105]]);
const shop = path("k-timur-yard", 18, [[-11, -40], [12, -40], [21, -32], [21, -14]]);
const partsBypass = path("k-shop-bypass", 12, [[2, -40], [10, -48], [23, -48], [30, -40], [30, -30], [21, -22]]);
const connector = path("k-market-street", 12, [[-79, 24], [-73, 38], [-56, 49], [-19, 51], [-2, 60], [12, 72]]);
const venueTurnaround = path("k-stage-turnaround", 13, [
  [12, 72], [19, 79], [18, 87], [7, 89], [-5, 82], [-12, 70], [-25, 52],
]);
const sprint = path("k-sprint", 20, [
  [39, -147], [39, -118], [39, -72], [43, -54], [55, -46], [69, -46], [82, -54], [87, -72],
  [87, -122], [92, -140], [104, -148], [119, -148], [131, -140], [137, -121],
  [137, -74], [134, -52], [123, -37], [105, -25], [76, -10], [60, 7], [58, 31],
]);
const finalCorridor: RoadPath = {
  ...path("k-workshop-corridor", 19, [
    [154, -55], [154, -29], [154, -7], [154, 15], [154, 42], [154, 61],
    [151, 81], [147, 104], [147, 130], [149, 147],
    [145, 157], [132, 162], [109, 162], [81, 162], [57, 162], [40, 158],
    [25, 149], [21, 134], [21, 112], [22, 91], [29, 75],
    [41, 63], [53, 56], [57, 46], [51, 35], [39, 29], [29, 20],
    [26, 5], [27, -13], [32, -31], [34, -44],
  ]),
  elevations: [0, 0.9, 0.28, 0.06, 0.32, 1.65, 2.4, 2.1, 1.2, 0.72,
    0.48, 0.40, 0.65, 1.0, 1.25, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0.60, 0.24, 0.09, 0, 0, 0, 0],
};
const tandem = path("k-tandem", 22, [
  [12, 72], [48, 72], [69, 72], [89, 77], [103, 90], [108, 108], [103, 125], [89, 137],
  [72, 140], [51, 135], [31, 129], [13, 133], [0, 147], [-11, 155], [-34, 157],
]);
const bypass = path("k-service-ring", 14, [
  [-133, 111], [-126, 128], [-113, 141], [-88, 147], [-64, 144], [-54, 130], [-54, 105],
  [-57, 91], [-78, 82], [-112, 82], [-128, 88], [-133, 111],
]);

export const KRASNODAR_LAYOUT: CityLayout = {
  id: "krasnodar",
  bounds: { minX: -174, maxX: 174, minZ: -174, maxZ: 174 },
  roads: [origin, yard, avenue, approach, bayRoad, shop, partsBypass, connector, venueTurnaround, sprint, tandem, bypass, finalCorridor],
  trafficRoutes: [{
    id: "k-civilian-market",
    points: [
      ...yard.points.slice().reverse(), ...avenue.points.slice(1),
    ],
  }, { id: "k-civilian-service", points: bypass.points }],
  signalJunctions: [point(-11, -40)],
  parcels: [
    { ...point(-122, -112), width: 28, depth: 16, rotation: 0, zone: "downtown" },
    { ...point(-104, -34), width: 37, depth: 22, rotation: 0, zone: "downtown" },
    { ...point(-105, 19), width: 19, depth: 15, rotation: 0, zone: "downtown" },
    { ...point(-50, -46), width: 19, depth: 24, rotation: 0, zone: "downtown" },
    { ...point(-47, -83), width: 42, depth: 35, rotation: 0, zone: "downtown" },
    { ...point(-35, 83), width: 19, depth: 25, rotation: 0.1, zone: "downtown" },
    { ...point(-55, 59), width: 29, depth: 10, rotation: 0, zone: "downtown" },
    { ...point(-102, 62), width: 31, depth: 13, rotation: 0, zone: "downtown" },
    { ...point(-101, 125), width: 15, depth: 11, rotation: 0, zone: "downtown" },
    { ...point(-110, 97), width: 21, depth: 10, rotation: 0, zone: "downtown" },
    { ...point(18, -57), width: 18, depth: 10, rotation: 0, zone: "downtown" },
    { ...point(0, -88), width: 16, depth: 24, rotation: 0, zone: "downtown" },
    { ...point(64, -104), width: 16, depth: 22, rotation: 0, zone: "downtown" },
    { ...point(112, -98), width: 14, depth: 32, rotation: 0, zone: "downtown" },
    { ...point(120, 35), width: 28, depth: 22, rotation: 0, zone: "downtown" },
    { ...point(164, 125), width: 6, depth: 19, rotation: 0, zone: "downtown" },
  ],
  waterAreas: [],
  portSites: [],
  landmarks: [
    { id: "k-timur-workshop", kind: "depot", ...point(4, -26), width: 12, depth: 9, rotation: 0 },
    { id: "k-client-bakery", kind: "depot", ...point(-77, 97), width: 12, depth: 9, rotation: 0 },
    { id: "k-park-stadium", kind: "stadium", ...point(47, 105), width: 38, depth: 22, rotation: 0 },
    { id: "k-tandem-spectators", kind: "spectator-stand", ...point(133, 103), width: 15, depth: 5, rotation: -Math.PI / 2 },
    { id: "k-sprint-spectators", kind: "spectator-stand", ...point(113, -4), width: 15, depth: 5, rotation: Math.PI },
  ],
};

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
    krasnodarGate("k05-grid", tandem, 0, 0.70, ["k05-arc-a-entry"], { probe: "nose" }),
    krasnodarGate("k05-arc-a-entry", tandem, 2, 0.55, ["k05-arc-a-inner"]),
    krasnodarGate("k05-arc-a-inner", tandem, 4, 0.55, ["k05-arc-a-exit"]),
    krasnodarGate("k05-arc-a-exit", tandem, 6, 0.50, ["k05-transition"]),
    krasnodarGate("k05-transition", tandem, 8, 0.43, ["k05-arc-b-entry"]),
    krasnodarGate("k05-arc-b-entry", tandem, 9, 0.52, ["k05-arc-b-outer"]),
    krasnodarGate("k05-arc-b-outer", tandem, 11, 0.60, ["k05-arc-b-exit"]),
    krasnodarGate("k05-arc-b-exit", tandem, 12, 0.75, ["k05-finish"]),
    krasnodarGate("k05-finish", tandem, 13, 0.77, [], { probe: "nose" }),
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
