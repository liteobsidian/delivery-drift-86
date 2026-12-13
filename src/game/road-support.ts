import { deckHeight } from "./deck";
import type { RoadPath } from "./map-layouts";
import type { RoadSupport } from "./missions/gates";

/** Highest eligible surface at or just above the reference height. */
export function roadSupportAt(
  roads: readonly RoadPath[], x: number, z: number, maxHeight: number, allowedEdges?: readonly string[],
): RoadSupport | null {
  type Candidate = RoadSupport & { distance: number };
  let nearest: Candidate | null = null;
  for (const road of roads) {
    if (allowedEdges && !allowedEdges.includes(road.id)) continue;
    let onRoad: Candidate | null = null;
    const surface = road.elevations && deckHeight(road,x,z);
    if (surface !== undefined && surface > maxHeight) continue;
    if (surface !== undefined) onRoad = { height:surface, edgeId:road.id, layerId:road.layerId ?? 0, distance:Infinity };
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      const dx = b.x - a.x, dz = b.z - a.z;
      const lengthSq = dx * dx + dz * dz;
      if (!lengthSq) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lengthSq));
      const distance = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (distance > road.width / 2 || (onRoad && distance >= onRoad.distance)) continue;
      const y0 = road.elevations?.[i - 1] ?? 0;
      const y1 = road.elevations?.[i] ?? 0;
      if (surface === undefined && (y0 || y1)) continue;
      const height = surface ?? y0 + (y1 - y0) * t;
      onRoad = { height, layerId: road.layerId ?? 0, edgeId: road.id, distance };
    }
    // A vertex within the road width must not mask a nearer point on the same slope.
    if (!onRoad || onRoad.height > maxHeight || (nearest
      && (onRoad.height < nearest.height || (onRoad.height === nearest.height && onRoad.distance >= nearest.distance)))) continue;
    nearest = onRoad;
  }
  return nearest && { height: nearest.height, layerId: nearest.layerId, edgeId: nearest.edgeId };
}
