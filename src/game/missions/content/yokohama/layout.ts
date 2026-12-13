import type { CityLayout, CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";

const point = (x: number, z: number): CityPoint => ({ x, z });
function road(id: string, width: number, coordinates: readonly (readonly [number, number])[]): RoadPath {
  return { id: `y-${id}`, width, points: coordinates.map(([x, z]) => point(x, z)) };
}

export const intake = road("dispatch", 15, [[-187, -131], [-159, -131], [-141, -131]]);
export const terminal = road("terminal-chicane", 13, [
  [-141, -131], [-124, -119], [-121, -96], [-108, -83], [-93, -76], [-89, -53],
  [-96, -26], [-100, 4], [-94, 24],
]);
export const boulevard = road("port-boulevard", 18, [
  [-141, -131], [-141, -108], [-150, -83], [-150, -53], [-144, -20], [-125, 6], [-109, 21], [-94, 24],
]);
const serviceStreet = road("port-service-street", 13, [
  [-144, -20], [-157, -6], [-173, -12], [-178, -36], [-180, -66], [-178, -94], [-169, -117], [-141, -131],
]);
export const transfer = road("quay-approach", 16, [[-94, 24], [-73, 24], [-51, 24], [-35, 29]]);
export const displayArc = road("observer-apron", 18, [[-35, 29], [-24, 35], [-15, 47], [-12, 63], [-17, 77]]);
export const displayBypass = road("apron-bypass", 14, [[-35, 29], [-39, 43], [-37, 61], [-27, 74], [-17, 77]]);
export const berth = road("power-station-pier", 18, [[-17, 77], [-17, 112], [-15, 133], [-15, 147]]);
export const frameOrigin = road("frame-dispatch", 14, [[-174, -2], [-151, 2], [-133, 16]]);
export const frameRoad = road("assembly-street", 15, [[-133, 16], [-138, 35], [-134, 57], [-115, 77], [-93, 82], [-75, 95], [-54, 95]]);
export const overpass: RoadPath = {
  ...road("assembly-overpass", 16, [[-133, 16], [-116, 22], [-98, 36], [-85, 49], [-80, 68], [-59, 73], [-54, 95]]),
  elevations: [0, 2.7, 5, 5.8, 4.7, 2.9, 0], openSpans: [1, 2, 3, 4],
  landings: { 0: [0.47, 0], 5: [0, 0.51] },
};
export const frameBay = road("permit-desk", 16, [[-54, 95], [-53, 119], [-45, 136], [-31, 145], [-15, 147]]);

export const sprint = road("ken-warehouse-corridor", 21, [
  [30, -161], [30, -129], [30, -79], [34, -59], [47, -48], [62, -48], [76, -58], [82, -76],
  [82, -132], [88, -153], [101, -163], [117, -163], [132, -152], [138, -129],
  [139, -78], [145, -56], [157, -38], [176, -15], [184, 10], [179, 34], [164, 53], [141, 63],
]);
export const tandem = road("mika-berth-ring", 22, [
  [30, 81], [66, 81], [87, 81], [107, 86], [121, 99], [126, 117], [121, 134], [107, 146],
  [90, 149], [69, 144], [49, 138], [31, 142], [18, 156], [7, 164], [-16, 166],
]);
export const finalStart = road("ken-loop-grid", 20, [[-191, 8], [-191, 35], [-190, 51]]);
export const finalInside = road("ken-loop-inside", 14, [
  [-190, 51], [-185, 71], [-173, 86], [-153, 94], [-130, 103], [-114, 125],
]);
export const finalOutside = road("ken-loop-outside", 16, [
  [-190, 51], [-200, 74], [-197, 99], [-184, 124], [-162, 137], [-138, 137], [-114, 125],
]);
export const finalCommon = road("ken-loading-loop", 20, [
  [-114, 125], [-96, 123], [-81, 113], [-77, 95], [-80, 60], [-75, 38], [-63, 23], [-48, 16],
  [-23, 12], [-9, 0], [-4, -17], [-6, -38], [-12, -62], [-13, -91], [-8, -123], [0, -156], [10, -174],
]);

export const YOKOHAMA_LAYOUT: CityLayout = {
  id: "yokohama",
  bounds: { minX: -213, maxX: 207, minZ: -190, maxZ: 200 },
  trafficSide: "left",
  roads: [
    intake, terminal, boulevard, serviceStreet, transfer, displayArc, displayBypass, berth, frameOrigin, frameRoad, overpass, frameBay,
    sprint, tandem, finalStart, finalInside, finalOutside, finalCommon,
  ],
  terminalWindow: {
    x: -113.85, z: -88.85, heading: Math.PI / 4, width: 13,
    levelRoadId: terminal.id, closedSeconds: 30, openSeconds: 20,
  },
  trafficRoutes: [{
    id: "y-port-lane", points: [...boulevard.points.slice(0, 5), ...serviceStreet.points.slice(1)],
  }],
  signalJunctions: [],
  barriers: [{ x: 30, z: -133, width: 0.9, depth: 38, rotation: 0 }],
  parcels: [],
  waterAreas: [{ id: "y-harbor-basin", points: [point(-213, 180), point(207, 180), point(207, 200), point(-213, 200)] }],
  portSites: [
    { id: "y-osanbashi-deck", kind: "pier", ...point(-84, 184), width: 56, depth: 25, rotation: 0 },
    { id: "y-osanbashi-boardwalk", kind: "pier", ...point(-84, 173), width: 30, depth: 23, rotation: 0.14 },
    { id: "y-ro-ro", kind: "cargo-ship", ...point(131, 191), width: 81, depth: 12, rotation: 0 },
    { id: "y-container-city", kind: "container-yard", ...point(175, 88), width: 43, depth: 16, rotation: 0.05 },
    { id: "y-orange-gantry", kind: "gantry-crane", ...point(105, 166), width: 36, depth: 8, rotation: 0 },
    { id: "y-blue-gantry", kind: "gantry-crane", ...point(150, 178), width: 31, depth: 6, rotation: 0 },
    { id: "y-port-hall", kind: "warehouse", ...point(12, -98), width: 20, depth: 25, rotation: 0 },
    { id: "y-ken-shed", kind: "warehouse", ...point(109, -104), width: 23, depth: 28, rotation: 0 },
    { id: "y-freight-storage", kind: "container-yard", ...point(-54, -74), width: 25, depth: 34, rotation: 0 },
  ],
  landmarks: [
    { id: "y-minato-mirai-tower", kind: "port-tower", ...point(191, 152), width: 16, depth: 16, rotation: 0 },
    { id: "y-minato-mirai-sail", kind: "marina", ...point(166, 143), width: 25, depth: 10, rotation: 0 },
    { id: "y-apron-observers", kind: "spectator-stand", ...point(3, 54), width: 13, depth: 4, rotation: Math.PI / 2 },
  ],
};

export function gate(id: string, route: RoadPath, segment: number, fraction: number, successors: string[],
  options: { offset?: number; halfWidth?: number; probe?: GateDef["probe"] } = {},
): GateDef {
  const a = route.points[segment], b = route.points[segment + 1];
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (b.x - a.x) / length, z = (b.z - a.z) / length;
  const offset = options.offset ?? 0;
  const ay = route.elevations?.[segment] ?? 0, by = route.elevations?.[segment + 1] ?? 0;
  const y = ay + (by - ay) * fraction;
  return { id, center: { x: a.x + (b.x - a.x) * fraction + z * offset,
    y, z: a.z + (b.z - a.z) * fraction - x * offset },
  forwardXZ: { x, z }, halfWidth: options.halfWidth ?? route.width / 2 - 0.8,
  allowedEdges: [route.id], layerId: route.layerId ?? 0, heightBand: [y - 0.22, y + 0.55], successors,
  probe: options.probe };
}
