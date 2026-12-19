import type { CityLayout, CityPoint, RoadPath, CityLandmark, CityParcel, PortSite } from "./map-layouts";

interface Street {
  id: string;
  width: number;
  // A coordinate [x, z, optional altitude] or a vertex "street:index".
  points: (number[] | string)[];
  layerId?: number;
  landings?: Record<string, number[]>;
  startApron?: number;
  openSpans?: number[];
  edgeStripeColor?: number;
}

interface Plan {
  id: string;
  bounds: CityLayout["bounds"];
  roads: Record<string, Street>;
  trafficRoutes: { id: string; path: string[] }[];
  signalJunctions: CityPoint[];
  waterAreas: CityLayout["waterAreas"];
  landmarks: (Omit<CityLandmark, "kind"> & { kind: string })[];
  portSites: (Omit<PortSite, "kind"> & { kind: string })[];
  parcels: (Omit<CityParcel, "zone"> & { zone: string })[];
}

// Pure, linear unpacking. Junctions refer to one exact surveyed vertex, including
// its deck height. City construction, map ink, AI and collision all share this data.
export function compileCity<T extends Plan>(source: T) {
  const roads: Record<string, RoadPath> = Object.create(null);
  const ids = new Set<string>();
  const pending: (() => void)[] = [];
  const { minX, maxX, minZ, maxZ } = source.bounds;
  const fail = (path: string): never => { throw Error(`Invalid city plan ${source.id} / ${path}`); };
  if (![minX, minZ, maxX, maxZ].every(Number.isFinite) || minX >= maxX || minZ >= maxZ) fail("bounds");
  for (const [name, street] of Object.entries(source.roads)) {
    const { points: vertices, id, width, ...profile } = street;
    if (!/^[a-zA-Z][\w-]*$/.test(name) || !id || ids.has(id) || !Number.isFinite(width) || width < 4 || vertices.length < 2) fail(name);
    ids.add(id);
    const points: CityPoint[] = [], heights: number[] = [];
    const joints: RoadPath["joints"] = {};
    for (const [i, vertex] of vertices.entries()) {
      let x: number, z: number, y: number;
      if (typeof vertex === "string") {
        if (!/^[a-zA-Z][\w-]*:-?\d+$/.test(vertex)) fail(name + " → " + vertex);
        const [key, index] = vertex.split(":");
        const road = roads[key];
        const point = road?.points.at(Number(index));
        if (!point) return fail(name + " → " + vertex);
        ({ x, z } = point);
        y = road.elevations?.at(Number(index)) ?? 0;
        // A shared elevated endpoint must have a single cross-section, even at
        // a turn. Otherwise two end rails can cut across the new exit.
        const first = i === 0;
        const start = point === road.points[0];
        if (y && (first || i === vertices.length - 1) && (start || point === road.points.at(-1))) {
          const key = first ? "start" : "end";
          const other = start ? "start" : "end";
          const cuts = road.joints ??= {};
          if (cuts[other]) fail(name + " ambiguous junction");
          const shared = Math.max(road.width, width);
          joints[key] = { next: road.points.at(start ? 1 : -2)!, width: shared };
          // Fill the other tangent after all vertices of the new road exist.
          cuts[other] = { next: { x, z }, width: shared };
          pending.push(() => { cuts[other]!.next = points.at(first ? 1 : -2)!; });
        }
      } else {
        if (vertex.length < 2 || vertex.length > 3) fail(name);
        [x, z, y = 0] = vertex;
      }
      if (![x, z, y].every(Number.isFinite) || x < minX || x > maxX || z < minZ || z > maxZ) fail(name + ":" + i);
      if (i) {
        const length = Math.hypot(points[i - 1].x - x, points[i - 1].z - z);
        if (length < 0.1 || Math.abs(heights[i - 1] - y) > length * 0.35) fail(name + " grade " + i);
      }
      points.push({ x, z });
      heights.push(y);
    }
    const segment = (i: number) => Number.isInteger(i) && i >= 0 && i < vertices.length - 1;
    if (profile.openSpans?.some(i => !segment(i))) fail(name + " span");
    for (const [index, landing] of Object.entries(profile.landings ?? {})) {
      if (!segment(+index) || landing.length !== 2 || !landing.every(n => Number.isFinite(n) && n >= 0)
          || landing[0] + landing[1] >= 1) fail(name + " landing " + index);
    }
    roads[name] = { ...profile, id, width, points, joints, elevations: heights.some(Boolean) ? heights : undefined,
      landings: profile.landings as RoadPath["landings"] };
  }
  for (const join of pending) join();
  if (!ids.size) fail("missing roads");
  const routeIds = new Set<string>();
  const trafficRoutes = source.trafficRoutes.map(({ id, path }) => {
    if (!id || routeIds.has(id)) fail("traffic route " + id);
    routeIds.add(id);
    const points: CityPoint[] = [];
    for (const leg of path) {
      if (!/^-?[a-zA-Z][\w-]*(?::\d+)?$/.test(leg)) fail(id + " → " + leg);
      const [name, until] = leg.replace(/^-/, "").split(":");
      const route = roads[name];
      if (!route || (until && !route.points[Number(until)])) fail(id + " → " + leg);
      const slice = route.points.slice(0, until ? Number(until) + 1 : undefined);
      // Ground patrols follow speed bumps, but should never be routed
      // across an elevated deck or into the lane under it.
      if (slice.length < 2 || route.elevations?.slice(0, slice.length).some(y => Math.abs(y) > 0.25)) fail(id + " ground route " + name);
      if (leg.startsWith("-")) slice.reverse();
      if (points.length && !coincident(points.at(-1)!, slice[0])) fail(id + " gap at " + name);
      points.push(...slice.slice(points.length ? 1 : 0));
    }
    if (points.length < 4 || !coincident(points[0], points.at(-1)!)) fail(id + " loop");
    return { id, points };
  });
  const layout = { ...source, roads: Object.values(roads), trafficRoutes } as CityLayout;
  return { layout, roads: roads as Record<keyof T["roads"], RoadPath> };
}

function coincident(a: CityPoint, b: CityPoint) {
  return a.x === b.x && a.z === b.z;
}
