import { deckHeight } from "../../../deck";
import type { CityLayout, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";

type Vertex = readonly [x: number, z: number, elevation?: number];
const road = (id: string, width: number, vertices: readonly Vertex[]): RoadPath => ({
  id: `sochi-season-${id}`, width, points: vertices.map(([x, z]) => ({ x, z })),
  elevations: vertices.map(([, , y = 0]) => y),
});
const origin = road("service-apron", 18, [[-162, 0], [-117, 0]]);
const serviceLoop = road("service-loop", 13, [[-162, 0], [-171, -12], [-171, -33], [-160, -42], [-131, -42], [-119, -30], [-117, 0]]);
const upper = road("overlook-road", 15, [
  [-117, 0], [-95, -14, 1.94], [-76, -41, 7.5], [-54, -56, 10.4], [-25, -54, 10.4],
  [-3, -38, 8.6], [12, -14, 3.14], [30, 0],
]);
// Shared branch mouths are level across the full width of both roads.
upper.landings = { 0: [0.52, 0], 4: [0.61, 0], 6: [0, 0.38] };
upper.openSpans = [4, 5];
const underpass = road("overlook-underpass", 12, [
  [4, 29], [-5, 14], [-8, -15], [-13, -35], [-16, -58], [-22, -86], [-36, -94],
]);
underpass.layerId = 1;
const lower = road("seafront-road", 17, [
  [-117, 0], [-94, 28, .9], [-69, 42], [-29, 40], [4, 29], [30, 0],
]);
lower.landings = { 0: [0.32, 0], 1: [0, 0.36] };
const depot = road("receiving-lane", 17, [[30, 0], [59, 0], [86, 0]]);
const show = road("dry-apron", 18, [[59, 0], [81, 3], [93, 10], [99, 22], [97, 36], [88, 47]]);
const bypass = road("straight-unload", 12, [[59, 0], [64, 12], [67, 25], [76, 38], [88, 47]]);
const photoBay = road("photo-bay", 18, [[88, 47], [87, 67], [87, 79]]);
const terrace = road("kitchen-terrace", 15, [
  [30, 0], [44, -9], [53, -25, 2.82], [58, -43, 6], [69, -55, 7.2], [90, -57, 7.2], [97, -57, 7.2],
]);
terrace.landings = { 1: [0.30, 0], 2: [0, 0.42], 3: [0.58, 0] };
const tech = road("upper-technical", 15, [
  [58, -43, 6], [48, -56, 6], [31, -66, 8.2], [8, -71, 10.4], [-15, -72, 10.4], [-35, -72, 10.4],
]);
const techShortcut = road("single-lane-access", 10, [[-25, -54, 10.4], [-25, -63, 10.4], [-22, -69, 10.4], [-15, -72, 10.4]]);
const techAccess = road("technical-hairpin", 12, [
  [-25, -54, 10.4], [-11, -57, 10.4], [-2, -63, 10.4], [-2, -70, 10.4], [-15, -72, 10.4],
]);
tech.openSpans = [3, 4];
techShortcut.openSpans = [0, 1, 2];
techAccess.openSpans = [0, 1, 2, 3];
const sprint = road("club-descent", 24, [
  [96, -153], [116, -153], [136, -153], [151, -146, 1], [155, -130, 3.1], [150, -114, 5.5],
  [137, -101, 6.8], [124, -91, 6.4], [121, -76, 4.8], [130, -60, 2.6], [147, -48, 0.6],
  [155, -28], [154, 0], [154, 30], [154, 53],
]);
const final = road("plateau-sector", 23, [
  [-72, 152, 8], [-46, 152, 8], [-26, 148, 7.3], [-14, 137, 6.4], [-11, 120, 4.6], [-16, 104, 3.4],
  [-29, 94, 2.8], [-47, 88, 2.8], [-59, 76, 1.1], [-59, 61], [-49, 48],
  [-35, 44], [-20, 45], [-7, 50], [6, 55], [24, 57],
]);
const shelf = road("shelf-sector", 23, [
  [-156, 95], [-133, 95], [-114, 98, 1.8], [-101, 107, 3.7], [-96, 123, 5.3], [-100, 137, 6.3],
  [-112, 147, 6.6], [-127, 149, 6.5], [-144, 151, 6.4], [-156, 158, 6.15], [-162, 171, 5.7],
  [-156, 184, 5.2], [-142, 187, 4.9], [-122, 186, 4], [-98, 183, 2.6],
]);

final.startApron = 6;

export const SOCHI_ROADS = { origin, serviceLoop, upper, lower, underpass, depot, show, bypass, photoBay, terrace, tech, techShortcut, techAccess, sprint, shelf, final };

export const SOCHI_LAYOUT: CityLayout = {
  id: "sochi", bounds: { minX: -180, maxX: 182, minZ: -174, maxZ: 207 },
  roads: Object.values(SOCHI_ROADS),
  trafficRoutes: [{ id: "sochi-season-service", points: [...origin.points, ...serviceLoop.points.slice(0, -1).reverse()] }],
  signalJunctions: [],
  railwayCrossing: { x: -145.5, z: 59, width: 0, minX: -180, maxX: -111, openSeconds: 8, closedSeconds: 15, isolated: true },
  barriers: [
    { x: -111, z: 59, width: 10.4, depth: 0.6, rotation: Math.PI / 2 },
    { x: 111, z: 23, width: 16, depth: 1.2, rotation: Math.PI / 2 },
  ],
  parcels: [
    { x: -144, z: -16, width: 26, depth: 12, rotation: 0, zone: "downtown" },
    { x: -128, z: 40, width: 17, depth: 16, rotation: 0, zone: "downtown" },
    { x: 113, z: 62, width: 17, depth: 14, rotation: 0, zone: "downtown" },
    { x: 44, z: 45, width: 19, depth: 13, rotation: 0, zone: "downtown" },
  ],
  waterAreas: [{ id: "sochi-black-sea", points: [
    { x: -180, z: 66 }, { x: -105, z: 66 }, { x: -97, z: 86 }, { x: -176, z: 83 }, { x: -180, z: 81 },
  ] }],
  portSites: [],
  landmarks: [
    { id: "sochi-marine-terminal", kind: "spire", x: -57, z: 12, width: 27, depth: 11, rotation: 0 },
    { id: "sochi-promenade-palms", kind: "palm-row", x: -86, z: 59, width: 29, depth: 1.6, rotation: 0 },
    { id: "sochi-show-observer", kind: "spectator-stand", x: 116.5, z: 23, width: 12, depth: 6, rotation: Math.PI / 2 },
    { id: "sochi-studio-depot", kind: "depot", x: 111, z: 47, width: 13, depth: 11, rotation: 0 },
    { id: "sochi-sprint-grandstand", kind: "spectator-stand", x: 172, z: 7, width: 17, depth: 6, rotation: Math.PI / 2 },
  ],
};

export function sochiGate(id: string, lane: RoadPath, segment: number, fraction: number, successors: readonly string[],
  options: { offset?: number; halfWidth?: number; nose?: boolean; reverse?: boolean } = {},
): GateDef {
  const a = lane.points[segment], b = lane.points[segment + 1];
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (b.x - a.x) / length, z = (b.z - a.z) / length;
  const offset = options.offset ?? 0;
  const cx = a.x + (b.x - a.x) * fraction + z * offset;
  const cz = a.z + (b.z - a.z) * fraction - x * offset;
  const y = deckHeight(lane, cx, cz) ?? lane.elevations?.[segment] ?? 0;
  const direction = options.reverse ? -1 : 1;
  return {
    id, center: { x: cx, y, z: cz },
    forwardXZ: { x: x * direction, z: z * direction }, halfWidth: options.halfWidth ?? lane.width / 2 - 0.9,
    allowedEdges: [lane.id], layerId: lane.layerId ?? 0, heightBand: [y - 0.38, y + 0.45], successors,
    probe: options.nose ? "nose" : "center",
  };
}
