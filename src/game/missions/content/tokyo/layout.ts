import type { CityLayout, CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";

const point = (x: number, z: number): CityPoint => ({ x, z });
const road = (id: string, width: number, coordinates: readonly (readonly [number, number])[]): RoadPath =>
  ({ id: `t-${id}`, width, points: coordinates.map(([x, z]) => point(x, z)) });

export const odaibaOrigin = road("odaiba-origin", 16, [[-191, -161], [-140, -161], [-128, -154]]);
export const shoppingLanes = road("shopping-lanes", 13, [
  [-128, -154], [-121, -139], [-121, -116], [-133, -103], [-133, -87], [-123, -75], [-111, -71],
]);
export const shoppingAvenue = road("shopping-avenue", 19, [
  [-128, -154], [-106, -153], [-85, -145], [-77, -124], [-77, -101], [-86, -82], [-111, -71],
]);
export const shopApproach = road("shop-approach", 16, [[-111, -71], [-125, -66], [-140, -66], [-154, -62]]);
export const shopShow = road("shop-show", 17, [
  [-154, -62], [-169, -57], [-178, -44], [-179, -29], [-171, -18], [-154, -15], [-140, -16],
]);
export const shopBypass = road("shop-bypass", 13, [
  [-154, -62], [-147, -48], [-147, -34], [-140, -16],
]);
export const shopPocket = road("shop-pocket", 12, [[-140, -16], [-123, -16], [-109, -19]]);

export const helmetStart = road("helmet-origin", 15, [[125, -171], [148, -171]]);
export const helmetHigh = {
  ...road("helmet-viaduct", 11.5, [[148, -171], [149, -151], [153, -130], [155, -105],
    [155, -82], [155, -67], [146, -55], [145, -43]]),
  layerId: 1, openSpans: [2,3,4], elevations: [0, 0, 3, 6, 6, 3.2, 0, 0],
};
export const helmetLow = road("helmet-collector", 17, [
  [148, -171], [169, -169], [190, -157], [197, -136], [193, -114], [178, -102],
  [157, -98], [140, -96], [128, -85], [128, -66], [134, -52], [145, -43],
]);
export const helmetBay = road("helmet-bay", 17, [[145, -43], [145, -26], [135, -16], [119, -15]]);

export const lightOrigin = road("light-origin", 16, [[-183, 20], [-183, 47], [-183, 75]]);
export const lightService = road("light-service", 12, [[-183, 75], [-183, 101], [-183, 143]]);
export const lightAvenue = road("light-avenue", 15, [
  [-183, 75], [-199, 85], [-203, 106], [-203, 130], [-196, 146], [-183, 147], [-183, 133],
]);
export const lightPocket = road("light-pocket", 13, [[-183, 143], [-183, 107], [-183, 89]]);
const rainbowBridge = {
  ...road("rainbow-bridge", 14, [[-209, 113], [-195, 110], [-178, 109], [-152, 109], [-132, 112], [-115, 123]]),
  layerId: 1, openSpans: [0,1,2], elevations: [5.4, 5.4, 6, 6, 3.4, 0],
};

export const ringGrid = road("ring-grid", 23, [[76, 24], [76, 48], [76, 75]]);
export const ringInner = road("ring-inner", 15, [
  [76, 75], [79, 91], [89, 105], [107, 112], [127, 114], [145, 116],
]);
export const ringOuter = road("ring-outer", 19, [
  [76, 75], [71, 96], [73, 116], [85, 133], [101, 140], [118, 138], [134, 129], [145, 116],
]);
export const ringFinish = road("ring-finish", 22, [
  [145, 116], [165, 109], [181, 94], [188, 74], [188, 49], [179, 32], [160, 24], [131, 24], [95, 24],
]);

export const club = road("club-two-exits", 22, [
  [-112, 31], [-89, 31], [-65, 31], [-50, 35], [-38, 46], [-30, 61], [-27, 77],
  [-33, 94], [-45, 104], [-64, 108], [-83, 102], [-99, 103], [-109, 113], [-114, 127], [-111, 148], [-105, 176],
]);
export const neon = road("neon-return", 24, [
  [-10, -27], [-10, -65], [-10, -94], [-4, -118], [11, -135], [31, -140], [48, -132],
  [62, -115], [65, -91], [55, -71], [36, -56], [27, -40], [33, -21], [46, -21], [64, -24], [88, -39],
]);

export const TOKYO_LAYOUT: CityLayout = {
  id: "tokyo",
  trafficSide: "left",
  bounds: { minX: -213, maxX: 213, minZ: -191, maxZ: 193 },
  roads: [
    odaibaOrigin, shoppingLanes, shoppingAvenue, shopApproach, shopShow, shopBypass, shopPocket,
    helmetStart, helmetHigh, helmetLow, helmetBay, lightOrigin, lightService, lightAvenue, lightPocket, rainbowBridge,
    ringGrid, ringInner, ringOuter, ringFinish, club, neon,
  ],
  trafficRoutes: [{
    id: "t-odaiba-shopping",
    points: [...shoppingAvenue.points, ...shoppingLanes.points.slice(0, -1).reverse()],
  }],
  railwayCrossing: { x: 0, z: 5, width: 0, minX: -213, maxX: 213, isolated: true, openSeconds: 8, closedSeconds: 24 },
  signalJunctions: [point(178, -102)],
  barriers: [
    { x: 85, z: 115, width: 13, depth: 1.4, rotation: Math.PI / 3 },
    { x: 112, z: 126, width: 22, depth: 1.4, rotation: 0 },
    { x: -193, z: 103, width: 1.2, depth: 21, rotation: 0 },
    { x: -10, z: -64, width: 1.0, depth: 13, rotation: 0 },
  ],
  parcels: [],
  waterAreas: [],
  portSites: [],
  landmarks: [
    { id: "t-shop-depot", kind: "depot", x: -122, z: -29, width: 13, depth: 7, rotation: 0 },
    { id: "t-shop-observers", kind: "spectator-stand", x: -195, z: -40, width: 12, depth: 4, rotation: Math.PI / 2 },
    { id: "t-helmet-workshop", kind: "depot", x: 157, z: -27, width: 10, depth: 8, rotation: -Math.PI / 2 },
    { id: "t-shrine-gate", kind: "torii", x: -88, z: -40, width: 13, depth: 6, rotation: Math.PI / 2 },
    { id: "t-tokyo-tower", kind: "radio-tower", x: 36, z: 110, width: 18, depth: 18, rotation: 0 },
    { id: "t-final-observers", kind: "spectator-stand", x: 72, z: -60, width: 19, depth: 4, rotation: 0 },
  ],
};

export function gate(id: string, path: RoadPath, segment: number, fraction: number, successors: string[],
  options: { offset?: number; halfWidth?: number; probe?: GateDef["probe"]; gear?: GateDef["gear"] } = {},
): GateDef {
  const a = path.points[segment], b = path.points[segment + 1];
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (b.x - a.x) / distance, z = (b.z - a.z) / distance;
  const offset = options.offset ?? 0;
  const ay = path.elevations?.[segment] ?? 0, by = path.elevations?.[segment + 1] ?? 0;
  const y = ay + (by - ay) * fraction;
  return { id, center: { x: a.x + (b.x - a.x) * fraction + z * offset,
    y, z: a.z + (b.z - a.z) * fraction - x * offset },
  forwardXZ: { x, z }, halfWidth: options.halfWidth ?? path.width / 2 - 0.9,
  allowedEdges: [path.id], layerId: path.layerId ?? 0, heightBand: [y - 0.3, y + 0.55], successors,
  probe: options.probe, gear: options.gear };
}
