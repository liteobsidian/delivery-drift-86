import type { RoadPath } from "./map-layouts";

export type DeckPoint = { x: number; z: number; y: number };
type Face = {
  span: number;
  a: DeckPoint;
  b: DeckPoint;
  c: DeckPoint;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  det: number;
};
const cache = new WeakMap<RoadPath, ReturnType<typeof makeDeck>>();

// Cut each bend once, including the centre seam. The tyre samples, retaining
// walls, rail posts and rendered triangles must all use these same vertices.
function makeDeck({ points, elevations, width, startApron, landings, joints }: RoadPath) {
  const normal = (a: RoadPath["points"][number], b: RoadPath["points"][number]) => {
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.z - a.z) / length, z: (a.x - b.x) / length };
  };
  const normals = points.slice(1).map((b, i) => normal(points[i], b));
  const corners = points.map((p, i) => {
    const start = i === 0 ? joints?.start : undefined;
    const end = i === normals.length ? joints?.end : undefined;
    const a = start ? normal(start.next, p) : normals[Math.max(0, i - 1)];
    const b = end ? normal(p, end.next) : normals[Math.min(i, normals.length - 1)];
    const scale = (start?.width ?? end?.width ?? width) / 2 / Math.max(0.25, 1 + a.x * b.x + a.z * b.z);
    const point = (side: number) => ({
      x: p.x + (a.x + b.x) * scale * side,
      z: p.z + (a.z + b.z) * scale * side,
      y: elevations?.[i] ?? 0,
    });
    return [point(-1), point(0), point(1)];
  });
  if (startApron && !joints?.start)
    for (const corner of corners[0]) {
      corner.x += normals[0].z * startApron;
      corner.z -= normals[0].x * startApron;
    }
  const sections = [corners[0]];
  const spans: number[] = [];
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i],
      b = corners[i + 1];
    const landing = landings?.[i];
    if (landing) {
      const insert = (t: number, y: number) => {
        sections.push(a.map((p, j) => ({ x: p.x + (b[j].x - p.x) * t, z: p.z + (b[j].z - p.z) * t, y })));
        spans.push(i);
      };
      if (landing[0]) insert(landing[0], a[1].y);
      if (landing[1]) insert(1 - landing[1], b[1].y);
    }
    sections.push(b);
    spans.push(i);
  }
  const faces: Face[] = [];
  function face(a: DeckPoint, b: DeckPoint, c: DeckPoint, span: number) {
    const det = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    if (Math.abs(det) < 1e-8) return;
    faces.push({
      span,
      a,
      b,
      c,
      det,
      minX: Math.min(a.x, b.x, c.x),
      maxX: Math.max(a.x, b.x, c.x),
      minZ: Math.min(a.z, b.z, c.z),
      maxZ: Math.max(a.z, b.z, c.z),
    });
  }
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1],
      b = sections[i];
    for (const j of [0, 1]) {
      face(a[j], b[j], b[j + 1], spans[i - 1]);
      face(b[j + 1], a[j + 1], a[j], spans[i - 1]);
    }
  }
  return { sections, faces, spans };
}

export function deck(road: RoadPath) {
  let value = cache.get(road);
  if (!value) cache.set(road, (value = makeDeck(road)));
  return value;
}

// Full-width retaining faces at the boundary between a tunnel and a solid ramp.
export function abutments(road: RoadPath): number[] {
  const { spans } = deck(road);
  const changes: number[] = [];
  if (road.openSpans)
    for (let i = 1; i < spans.length; i++) {
      if (road.openSpans.includes(spans[i - 1]) !== road.openSpans.includes(spans[i])) changes.push(i);
    }
  return changes;
}

export function deckHeight(road: RoadPath, x: number, z: number) {
  for (const { a, b, c, det, minX, maxX, minZ, maxZ } of deck(road).faces) {
    if (x < minX - 1e-7 || x > maxX + 1e-7 || z < minZ - 1e-7 || z > maxZ + 1e-7) continue;
    const u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / det;
    const v = ((z - a.z) * (b.x - a.x) - (x - a.x) * (b.z - a.z)) / det;
    if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001) return a.y + (b.y - a.y) * u + (c.y - a.y) * v;
  }
  return undefined;
}
