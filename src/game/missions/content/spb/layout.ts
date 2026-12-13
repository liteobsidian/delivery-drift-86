import type { CityLayout, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";

type Vertex = readonly [number, number, number?];
const road = (name: string, width: number, vertices: readonly Vertex[]): RoadPath => ({
  id: `spb-season-${name}`, width, points: vertices.map(([x, z]) => ({ x, z })),
  elevations: vertices.some(([, , height]) => height) ? vertices.map(([, , height = 0]) => height) : undefined,
});

const depot = road("carpenter-depot", 16, [[-112, -134], [-112, -104], [-112, -82]]);
const southRamp = road("west-bridge-south", 16, [
  [-112, -82], [-112, -56], [-112, -34, 3], [-112, -14, 6], [-112, -4, 6.4],
]);
const bridge = road("west-bridge-leaf", 16, [[-112, -4, 6.4], [-112, 16, 6.4]]);
const northRamp = road("west-bridge-north", 16, [
  [-112, 16, 6.4], [-112, 26, 6.4], [-112, 44, 3.4], [-109, 61], [-96, 69],
]);
northRamp.openSpans = [1, 2];
const bypass = road("fixed-embankment-crossing", 18, [
  [-112, -82], [-90, -76], [-64, -66], [-47, -49], [-43, -30, 2.2],
  [-43, -5, 5.2], [-43, 18, 5.2], [-43, 36, 3.1], [-52, 48, 1.1],
  [-69, 54], [-85, 60], [-96, 69],
]);
bypass.openSpans = [5];
const quay = road("carpenter-approach", 16, [[-96, 69], [-86, 73], [-67, 73]]);
const show = road("carpentry-show", 18, [[-67, 73], [-52, 74], [-42, 80], [-37, 91], [-39, 105], [-48, 116]]);
const showBypass = road("carpentry-rear", 12, [[-67, 73], [-65, 87], [-64, 101], [-60, 110], [-48, 116]]);
const carpenter = road("carpenter-bay", 17, [[-48, 116], [-43, 134], [-42, 147]]);
const palaceStart = road("printer-origin", 16, [[-202, 71], [-173, 71], [-157, 71]]);
const palaceStreet = road("palace-corner", 12, [
  [-157, 71], [-141, 79], [-129, 89], [-120, 103], [-105, 107], [-91, 108],
]);
const printQuay = road("print-embankment", 16, [
  [-157, 71], [-155, 48], [-142, 41], [-123, 43], [-109, 55], [-100, 79], [-91, 108],
]);
const printStops = road("two-print-signatures", 17, [[-91, 108], [-91, 128], [-93, 150], [-83, 163], [-62, 166]]);
const printOrganizer = road("print-organizer-entry", 16, [[-62, 166], [-42, 169], [-26, 166]]);
const stageStart = road("stage-dispatch", 17, [[18, -153], [46, -153], [62, -153]]);
const stageQuay = road("stage-quay", 17, [[62, -153], [89, -153], [111, -143], [118, -125], [119, -106], [120, -78]]);
const stageYard = road("stage-numbered-bays", 15, [
  [62, -153], [66, -131], [65, -111], [56, -94], [38, -88], [18, -88], [3, -96], [-4, -113], [1, -127], [14, -133],
]);

const sprint = road("wet-embankment-sprint", 22, [
  [-211, -166], [-211, -144], [-210, -114], [-207, -88], [-196, -68], [-180, -61], [-163, -65],
  [-150, -78], [-147, -99], [-150, -124], [-146, -145], [-132, -160], [-109, -166], [-83, -166], [-59, -164],
]);
const tandem = road("gold-lines", 23, [
  [3, 55, 2], [25, 55, 2], [45, 59, 2.05], [59, 69, 2.1], [66, 83, 1.7], [63, 98, 1.3],
  [52, 109, 0.9], [36, 114, 0.5], [19, 117, 0.3], [6, 124, 0.1], [0, 137], [5, 151], [20, 156],
  [41, 154], [65, 150],
]);
tandem.edgeStripeColor = 0xffc867;
const final = road("bridge-ramp-finals", 24, [
  [110, 211, 7.5], [136, 211, 7.5], [155, 206, 6.8], [168, 193, 5.7], [173, 174, 4.2], [167, 156, 3.1],
  [153, 145, 2.7], [134, 139, 2.7], [121, 127, 2.7], [118, 111, 2.7], [128, 97, 2.5],
  [143, 92, 2], [160, 94, 1.4], [176, 100, 0.9], [192, 106, 0.45], [214, 109],
]);

final.startApron = 6;
tandem.startApron = 6;

export const SPB_ROADS = {
  depot, southRamp, bridge, northRamp, bypass, quay, show, showBypass, carpenter, palaceStart, palaceStreet,
  printQuay, printStops, printOrganizer, stageStart, stageQuay, stageYard, sprint, tandem, final,
};

export const SPB_LAYOUT: CityLayout = {
  id: "spb", bounds: { minX: -232, maxX: 233, minZ: -192, maxZ: 230 },
  roads: Object.values(SPB_ROADS), trafficRoutes: [{
    id: "spb-civilian-print-loop", points: [...palaceStreet.points, ...printQuay.points.slice(0, -1).reverse()],
  }],
  signalJunctions: [],
  movableBridge: {
    roadId: bridge.id, centerX: -112, minZ: -4, maxZ: 16, deckHeight: 6.4, width: bridge.width,
    approachIds: [southRamp.id, northRamp.id], initialClosed: true, closedSeconds: 22, openSeconds: 16,
  },
  barriers: [
    { x: -26, z: 91, width: 14, depth: 0.7, rotation: Math.PI / 2 },
    { x: 182, z: 176, width: 18, depth: 0.9, rotation: Math.PI / 2 },
  ],
  parcels: [],
  waterAreas: [{ id: "season-neva", points: [{ x: -245, z: -5 }, { x: 246, z: -9 }, { x: 246, z: 20 }, { x: -245, z: 17 }] }],
  portSites: [],
  landmarks: [
    { id: "spb-season-palace", kind: "palace", x: -174, z: 108, width: 42, depth: 17, rotation: 0 },
    { id: "spb-season-gold-spire", kind: "spire", x: -23, z: 55, width: 17, depth: 19, rotation: 0 },
    { id: "spb-season-show-stand", kind: "spectator-stand", x: -23, z: 91, width: 13, depth: 4, rotation: Math.PI / 2 },
    { id: "spb-season-stage-depot", kind: "depot", x: 132, z: -93, width: 12, depth: 12, rotation: 0 },
  ],
};

export function spbGate(id: string, edge: RoadPath, segment: number, fraction: number, successors: readonly string[],
  options: { offset?: number; halfWidth?: number; nose?: boolean; reverse?: boolean } = {},
): GateDef {
  const a = edge.points[segment], b = edge.points[segment + 1];
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (b.x - a.x) / length, z = (b.z - a.z) / length, offset = options.offset ?? 0;
  const from = edge.elevations?.[segment] ?? 0;
  const y = from + ((edge.elevations?.[segment + 1] ?? 0) - from) * fraction;
  const sign = options.reverse ? -1 : 1;
  return { id, center: { x: a.x + (b.x - a.x) * fraction + z * offset, y, z: a.z + (b.z - a.z) * fraction - x * offset },
    forwardXZ: { x: x * sign, z: z * sign }, halfWidth: options.halfWidth ?? edge.width / 2 - 1.2,
    allowedEdges: [edge.id], layerId: edge.layerId ?? 0, heightBand: [y - 0.46, y + 0.52], successors,
    probe: options.nose ? "nose" : "center" };
}
