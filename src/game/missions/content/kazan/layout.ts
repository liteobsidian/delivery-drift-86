import type { CityLayout, CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";

export const point = (x: number, z: number): CityPoint => ({ x, z });
export const road = (id: string, width: number, coordinates: readonly (readonly [number, number])[]): RoadPath =>
  ({ id: `q-${id}`, width, points: coordinates.map(([x, z]) => point(x, z)) });

export const marketStart = road("market-origin", 14, [[-158, -134], [-126, -134]]);
export const marketLane = road("market-lane", 12, [
  [-126, -134], [-108, -134], [-94, -128], [-89, -112], [-89, -86], [-79, -74], [-59, -70],
]);
export const marketBoulevard = road("market-boulevard", 15, [
  [-126, -134], [-120, -117], [-120, -87], [-111, -71], [-95, -66], [-72, -67], [-59, -70],
]);
export const invoices = road("market-invoices", 17, [[-59, -70], [-41, -70], [-21, -70], [-4, -70]]);
export const marketShow = road("market-show", 17, [
  [-4, -70], [11, -68], [25, -57], [29, -42], [29, -30], [24, -23], [12, -20],
]);
export const showBypass = road("market-yard-bypass", 13, [
  [-4, -70], [-1, -56], [-1, -39], [3, -27], [12, -20],
]);
export const marketYard = road("market-yard", 16, [[12, -20], [12, 4], [23, 12], [39, 12]]);

export const railStart = road("rail-origin", 15, [[-156, -43], [-109, -43]]);
export const crossingRoad = road("rail-level-crossing", 14, [
  [-109, -43], [-109, -18], [-109, 16], [-109, 44], [-109, 60], [-103, 70], [-90, 75], [-68, 75],
]);
export const overpass = {
  ...road("rail-overpass", 16, [
    [-109, -43], [-80, -43], [-55, -43], [-42, -37], [-37, -22], [-37, 1],
    [-37, 19], [-37, 47], [-37, 65], [-46, 75], [-68, 75],
  ]),
  elevations: [0, 0, 0, 0, 0, 3.9, 6, 6, 1.8, 0, 0],
};
export const railDepot = road("rail-depot", 18, [[-68, 75], [-68, 92], [-64, 101], [-55, 105]]);

export const warehouseEntry = road("warehouse-dispatch", 16, [[-155, 94], [-122, 94], [-105, 94]]);
export const warehouseService = road("warehouse-closed-sector", 13, [
  [-105, 94], [-86, 94], [-72, 99], [-67, 111], [-67, 127], [-58, 137], [-42, 139],
]);
export const warehouseStreet = road("warehouse-market-road", 16, [
  [-105, 94], [-95, 107], [-95, 135], [-87, 148], [-72, 153], [-53, 150], [-42, 139],
]);
export const warehouseYard = road("warehouse-bay", 17, [[-42, 139], [-25, 139], [-9, 139]]);

export const interchangeStart = road("interchange-start", 22, [[-34, -111], [-4, -111], [13, -111]]);
export const interchangeInner = road("interchange-inner", 13, [
  [13, -111], [25, -96], [34, -81], [48, -75], [69, -75], [92, -74], [123, -79],
]);
export const interchangeWide = road("interchange-wide", 16, [
  [13, -111], [30, -128], [52, -135], [72, -130], [88, -112], [99, -86],
]);
export const interchangeFinish = road("interchange-finish", 19, [
  [99, -86], [123, -79], [141, -64], [146, -47], [146, -23], [146, 6],
]);

export const tandem = road("tandem-diagonal", 22, [
  [-2, 73], [24, 73], [44, 73], [60, 78], [72, 90], [75, 106], [70, 120],
  [58, 131], [42, 133], [28, 125], [18, 110], [7, 103], [-7, 107], [-18, 118], [-21, 131], [-33, 155],
]);
export const nightSprint = road("night-rail-straight", 20, [
  [154, 157], [154, 138], [154, 109], [149, 86], [135, 73], [116, 69], [105, 75], [97, 88],
  [96, 109], [99, 132], [110, 152], [132, 167], [159, 170], [183, 166], [199, 151], [205, 129],
  [203, 105], [193, 83], [176, 65], [156, 51], [133, 45], [112, 45], [90, 45], [75, 45],
]);

export const KAZAN_LAYOUT: CityLayout = {
  id: "kazan",
  bounds: { minX: -174, maxX: 216, minZ: -174, maxZ: 187 },
  roads: [marketStart, marketLane, marketBoulevard, invoices, marketShow, showBypass, marketYard,
    railStart, crossingRoad, overpass, railDepot, warehouseEntry, warehouseService, warehouseStreet, warehouseYard,
    interchangeStart, interchangeInner, interchangeWide, interchangeFinish, tandem, nightSprint],
  trafficRoutes: [{
    id: "q-market-civilian",
    points: [...marketLane.points, ...marketBoulevard.points.slice(0, -1).reverse(), marketLane.points[0]],
  }],
  signalJunctions: [],
  railwayCrossing: { x: -109, z: 30, width: 14, minX: -174, maxX: 216, openSeconds: 15, closedSeconds: 24, levelRoadId: crossingRoad.id },
  barriers: [
    { x: 49, z: -93, width: 24, depth: 2, rotation: Math.PI / 10 },
    { x: 70, z: -85, width: 12, depth: 2, rotation: -Math.PI / 12 },
    { x: 149, z: 162.8, width: 20, depth: 1.4, rotation: 0 },
  ],
  parcels: [],
  waterAreas: [],
  portSites: [],
  landmarks: [
    { id: "q-kremlin", kind: "kremlin", x: 123, z: -142, width: 40, depth: 25, rotation: 0 },
    { id: "q-suyumbike", kind: "spire", x: 156, z: -128, width: 10, depth: 24, rotation: 0 },
    { id: "q-market-observers", kind: "spectator-stand", x: 43, z: -42, width: 13, depth: 3, rotation: Math.PI / 2 },
    { id: "q-market-depot", kind: "depot", x: -38, z: -53, width: 16, depth: 12, rotation: 0 },
    { id: "q-timur-depot", kind: "depot", x: -48, z: 86, width: 12, depth: 10, rotation: 0 },
    { id: "q-cargo-depot", kind: "depot", x: -36, z: 154, width: 20, depth: 12, rotation: 0 },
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
  forwardXZ: { x, z }, halfWidth: options.halfWidth ?? route.width / 2 - 0.9,
  allowedEdges: [route.id], layerId: route.layerId ?? 0, heightBand: [y - 0.3, y + 0.55], successors,
  probe: options.probe };
}
