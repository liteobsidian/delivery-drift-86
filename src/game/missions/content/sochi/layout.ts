import { deckHeight } from "../../../deck";
import type { RoadPath } from "../../../map-layouts";
import type { GateDef } from "../../gates";
import { compileCity } from "../../../city-plan";
import plan from "./city.json";

const city = compileCity(plan);
export const SOCHI_LAYOUT = city.layout;
export const SOCHI_ROADS = city.roads;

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
