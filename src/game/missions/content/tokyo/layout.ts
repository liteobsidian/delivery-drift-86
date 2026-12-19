import type { CityPoint, RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";
import { compileCity } from "../../../city-plan";
import plan from "./city.json";

const city = compileCity(plan);
export const TOKYO_LAYOUT = city.layout;
export const { odaibaOrigin, shoppingLanes, shoppingAvenue, shopApproach, shopShow, shopBypass, shopPocket, helmetStart, helmetHigh, helmetLow, helmetBay, lightOrigin, lightService, lightAvenue, lightPocket, ringGrid, ringInner, ringOuter, ringFinish, club, neon } = city.roads;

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
