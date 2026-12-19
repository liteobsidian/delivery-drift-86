import { deck } from "./deck";
import type { CityLayout, CityPoint, RoadPath } from "./map-layouts";

type Face = ReturnType<typeof deck>["faces"][number];
const side = (a: CityPoint, b: CityPoint, p: CityPoint) =>
  (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);

function height({ a, b, c, det }: Face, p: CityPoint) {
  return a.y + ((b.y - a.y) * side(c, a, p) + (c.y - a.y) * side(a, b, p)) / det;
}

// Clip the first road triangle to the second in plan view. Height differences
// are linear over the overlap, so the extrema must be at its vertices.
function intersection(left: Face, right: Face) {
  let poly: CityPoint[] = [left.a, left.b, left.c];
  const clip = [right.a, right.b, right.c];
  for (let i = 0; i < 3 && poly.length; i++) {
    const a = clip[i], b = clip[(i + 1) % 3];
    const out: CityPoint[] = [];
    let prev = poly.at(-1)!;
    let d = side(a, b, prev) * Math.sign(right.det);
    for (const point of poly) {
      const next = side(a, b, point) * Math.sign(right.det);
      if ((d < 0) !== (next < 0)) {
        const t = d / (d - next);
        out.push({ x: prev.x + (point.x - prev.x) * t, z: prev.z + (point.z - prev.z) * t });
      }
      if (next >= 0) out.push(point);
      prev = point;
      d = next;
    }
    poly = out;
  }
  return poly;
}

// Run when compiling published content, never on a driving frame.
export function auditClearance({ roads }: CityLayout) {
  const faults = new Set<string>();
  const active: { road: RoadPath; face: Face; open: boolean }[] = [];
  const surfaces = roads.flatMap(road => {
    const { faces } = deck(road);
    return faces.map(face => ({ road, face, open: !!road.openSpans?.includes(face.span) }));
  }).sort((a, b) => a.face.minX - b.face.minX);

  for (const surface of surfaces) {
    const { face: a, road } = surface;
    for (let i = active.length - 1; i >= 0; i--) {
      const other = active[i], b = other.face;
      if (b.maxX < a.minX) { active.splice(i, 1); continue; }
      if (road === other.road || (!road.elevations && !other.road.elevations) || b.maxZ < a.minZ || b.minZ > a.maxZ) continue;
      const overlap = intersection(a, b);
      if (overlap.length < 3) continue;
      const gap = overlap.map(p => height(a, p) - height(b, p));
      const min = Math.min(...gap), max = Math.max(...gap);
      if (min >= -0.02 && max <= 0.02) continue;
      // 2.4 m of vehicle clearance below the 0.7 m bridge slab.
      if ((min >= 3.1 && surface.open) || (max <= -3.1 && other.open)) continue;
      faults.add([road.id, other.road.id].sort().join(" / "));
    }
    active.push(surface);
  }
  return [...faults];
}
