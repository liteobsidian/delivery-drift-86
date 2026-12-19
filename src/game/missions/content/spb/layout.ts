import type { RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";
import { compileCity } from "../../../city-plan";
import plan from "./city.json";

const city = compileCity(plan);
export const SPB_LAYOUT = city.layout;
export const SPB_ROADS = city.roads;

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
