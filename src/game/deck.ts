import type { RoadPath } from "./map-layouts";

export type DeckPoint = { x: number; z: number; y: number };
type Face = {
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
function makeDeck({ points, elevations, width, startApron }: RoadPath) {
  const normals = points.slice(1).map((b, i) => {
    const a = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.z - a.z) / length, z: (a.x - b.x) / length };
  });
  const sections = points.map((p, i) => {
    const a = normals[Math.max(0, i - 1)],
      b = normals[Math.min(i, normals.length - 1)];
    const scale = width / 2 / Math.max(0.25, 1 + a.x * b.x + a.z * b.z);
    const point = (side: number) => ({
      x: p.x + (a.x + b.x) * scale * side,
      z: p.z + (a.z + b.z) * scale * side,
      y: elevations?.[i] ?? 0,
    });
    return [point(-1), point(0), point(1)];
  });
  if (startApron)
    for (const corner of sections[0]) {
      corner.x += normals[0].z * startApron;
      corner.z -= normals[0].x * startApron;
    }
  const faces: Face[] = [];
  function face(a: DeckPoint, b: DeckPoint, c: DeckPoint) {
    const det = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    if (Math.abs(det) < 1e-8) return;
    faces.push({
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
      face(a[j], b[j], b[j + 1]);
      face(b[j + 1], a[j + 1], a[j]);
    }
  }
  return { sections, faces };
}

export function deck(road: RoadPath) {
  let value = cache.get(road);
  if (!value) cache.set(road, (value = makeDeck(road)));
  return value;
}

export function deckHeight(road: RoadPath, x: number, z: number) {
  for (const { a, b, c, det, minX, maxX, minZ, maxZ } of deck(road).faces) {
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    const u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / det;
    const v = ((z - a.z) * (b.x - a.x) - (x - a.x) * (b.z - a.z)) / det;
    if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001) return a.y + (b.y - a.y) * u + (c.y - a.y) * v;
  }
  return undefined;
}
