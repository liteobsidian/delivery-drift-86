import { deck, deckHeight } from "./deck";
import type { RoadPath } from "./map-layouts";
import type { RoadSupport } from "./missions/gates";

// Build once for each immutable road list (including a raised bridge variant).
// Never allocate or scan the whole city for a tyre sample. Preserve source order
// for equally close roads and include mitered deck corners beyond the centreline.
const cache = new WeakMap<readonly RoadPath[], Map<number, RoadPath[]>>();
const cell = (value: number) => Math.floor(value / 24);
const empty: RoadPath[] = [];

function nearby(roads: readonly RoadPath[], x: number, z: number) {
  if (roads.length < 6) return roads;
  let index = cache.get(roads);
  if (!index) {
    index = new Map<number, RoadPath[]>();
    cache.set(roads, index);
    for (const road of roads) {
      const insert = (minX: number, minZ: number, maxX: number, maxZ: number) => {
        for (let u = cell(minX); u <= cell(maxX); u++) for (let v = cell(minZ); v <= cell(maxZ); v++) {
          const key = u * 65536 + v;
          const list = index!.get(key);
          if (!list) index!.set(key, [road]);
          else if (list.at(-1) !== road) list.push(road);
        }
      };
      const r = road.width / 2;
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1], b = road.points[i];
        insert(Math.min(a.x, b.x) - r, Math.min(a.z, b.z) - r, Math.max(a.x, b.x) + r, Math.max(a.z, b.z) + r);
      }
      if (road.elevations) for (const f of deck(road).faces) insert(f.minX, f.minZ, f.maxX, f.maxZ);
    }
  }
  return index.get(cell(x) * 65536 + cell(z)) ?? empty;
}

/** Highest eligible surface at or just above the reference height. */
export function roadSupportAt(
  roads: readonly RoadPath[], x: number, z: number, maxHeight: number, allowedEdges?: readonly string[],
): RoadSupport | null {
  type Candidate = RoadSupport & { distance: number };
  let nearest: Candidate | null = null;
  for (const road of nearby(roads, x, z)) {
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
      const ox = x - a.x - dx * t, oz = z - a.z - dz * t;
      const distance = ox * ox + oz * oz;
      if (distance > road.width * road.width / 4 || (onRoad && distance >= onRoad.distance)) continue;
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
