import type { CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";
import { compileCity } from "../../../city-plan";
import plan from "./city.json";

const city = compileCity(plan);
export const YOKOHAMA_LAYOUT = city.layout;
export const { intake, terminal, boulevard, transfer, displayArc, displayBypass, berth, frameOrigin, frameRoad, overpass, frameBay, sprint, tandem, finalStart, finalInside, finalOutside, finalCommon } = city.roads;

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
