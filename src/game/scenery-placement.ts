import type { Vector3 } from "three";
import { circleOrientedRectContact, pointInPolygon } from "./city-building-layout";
import { palmOffsets, PALM_BASE_RADIUS } from "./city-landmarks";
import { ROAD_W } from "./config";
import { deck } from "./deck";
import type { CityLayout, CityPoint } from "./map-layouts";
import type { Ramp } from "./ramps";
import { RoadSpatialIndex } from "./road-spatial-index";
import type { AABB } from "./world";

type Rect = NonNullable<AABB["collisionRect"]>;

// Keep the 1.5 m car circle clear right up to the edge of the road. The
// larger foot keeps clear of walls and shop awnings. Space includes the
// tree crown or lamp fixture and is measured against neighbouring posts.
const shapes = {
  tree:    { radius: 0.21, foot: 3.25, space: 4.1 },
  utility: { radius: 0.11, foot: 1.15, space: 1.8 },
  signal:  { radius: 0.18, foot: 1.25, space: 1.9 },
  lamp:    { radius: 0.25, foot: 1.25, space: 1.8 },
  palm:    { radius: PALM_BASE_RADIUS, foot: 0.8, space: 2.5 },
  stop:    { radius: 0,    foot: 2.3,  space: 2.6 },
  sign:    { radius: 0,    foot: 1.5,  space: 1.5 },
};
type Kind = keyof typeof shapes;
export interface SceneryPost extends CityPoint {
  kind: Exclude<Kind, "sign" | "stop">;
  height: number;
  down: boolean;
}

const CELL = 12;
const maxFoot = Math.max(...Object.values(shapes).map(s => s.foot));
const maxSpace = Math.max(...Object.values(shapes).map(s => s.space));
const key = (ix: number, iz: number) => ix * 65536 + iz;

interface Bucket {
  obstacles: Rect[];
  posts: SceneryPost[];
}

/** Insert into every cell reachable by a candidate. Both generation and
 * the fixed-step contact path then need just one lookup, including on seams. */
export class SceneryPlacement {
  private readonly cells = new Map<number, Bucket>();
  private readonly traffic: RoadSpatialIndex;
  readonly posts: SceneryPost[] = [];

  constructor(private readonly layout: CityLayout, private readonly roads: RoadSpatialIndex,
    buildings: readonly AABB[], ramps: readonly Ramp[], works: readonly (CityPoint & { barrier: boolean; yaw: number })[]) {
    // Traffic follows its own centreline with a fixed lane offset, even on narrow bends.
    this.traffic = new RoadSpatialIndex({ ...layout, roads: layout.trafficRoutes.map(route =>
      ({ ...route, width: 2 * (ROAD_W / 4 + 2.5) })) });
    for (const b of buildings) this.block(b.collisionRect ?? {
      x: (b.maxX + b.minX) / 2, z: (b.maxZ + b.minZ) / 2,
      width: b.maxX - b.minX, depth: b.maxZ - b.minZ, rotation: 0,
    });
    for (const r of ramps) this.block({ x: r.x, z: r.z, width: r.length, depth: r.width + 0.4, rotation: Math.atan2(r.dz, r.dx) });
    for (const item of works) this.block({
      x: item.x, z: item.z, width: item.barrier ? 2.15 : 0.52, depth: 0.56, rotation: -item.yaw,
    });
    for (const site of layout.landmarks) if (site.kind === "palm-row") {
      // The authored rows take precedence. Match the individual bases and
      // heights in city-landmarks, leaving the gaps between palms driveable.
      for (const [i, offset] of palmOffsets(site.width).entries()) {
        const x = site.x + offset * Math.cos(site.rotation), z = site.z + offset * Math.sin(site.rotation);
        this.insert("palm", x, z, 5.4 + (i % 3) * 0.9);
      }
    }
    const rail = layout.railwayCrossing;
    if (rail) this.block({ x: (rail.minX + rail.maxX) / 2, z: rail.z, width: rail.maxX - rail.minX, depth: 11, rotation: 0 });
    const gate = layout.terminalWindow;
    if (gate) this.block({ x: gate.x, z: gate.z, width: gate.width + 1, depth: 0.6, rotation: -gate.heading });
    for (const water of layout.waterAreas) {
      const p = water.points;
      for (let i = 0; i < p.length; i++) this.edge(p[i], p[(i + 1) % p.length], 0);
    }
    // The mitred edge of a raised bend can project beyond the road capsule.
    for (const r of layout.roads) if (r.elevations?.some(y => y > 0)) {
      const { sections } = deck(r);
      for (let i = 1; i < sections.length; i++) for (const j of [0, 2]) {
        const a = sections[i - 1][j], b = sections[i][j];
        if (a.y || b.y) this.edge(a, b, 0.3);
      }
    }
  }

  private edge(a: CityPoint, b: CityPoint, depth: number) {
    this.block({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, width: Math.hypot(b.x - a.x, b.z - a.z),
      depth, rotation: Math.atan2(b.z - a.z, b.x - a.x) });
  }

  private cover(x: number, z: number, ex: number, ez: number, insert: (cell: Bucket) => void) {
    const right = Math.floor((x + ex) / CELL), bottom = Math.floor((z + ez) / CELL);
    for (let i = Math.floor((x - ex) / CELL); i <= right; i++) {
      for (let j = Math.floor((z - ez) / CELL); j <= bottom; j++) {
        const id = key(i, j);
        let cell = this.cells.get(id);
        if (!cell) this.cells.set(id, cell = { obstacles: [], posts: [] });
        insert(cell);
      }
    }
  }

  block(rect: Rect) {
    const c = Math.abs(Math.cos(rect.rotation)), s = Math.abs(Math.sin(rect.rotation));
    this.cover(rect.x, rect.z, (c * rect.width + s * rect.depth) / 2 + maxFoot,
      (s * rect.width + c * rect.depth) / 2 + maxFoot, cell => cell.obstacles.push(rect));
  }

  clear(kind: Kind, x: number, z: number): boolean {
    const { foot, space, radius } = shapes[kind];
    const b = this.layout.bounds;
    if (x < b.minX + foot || x > b.maxX - foot || z < b.minZ + foot || z > b.maxZ - foot) return false;
    if (this.roads.covers(x, z, 1.5 + radius) || this.traffic.covers(x, z, radius)) return false;
    if (this.layout.waterAreas.some(w => pointInPolygon(x, z, w.points))) return false;
    const cell = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return true;
    for (const p of cell.posts) {
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (space + shapes[p.kind].space) ** 2) return false;
    }
    for (const r of cell.obstacles) if (circleOrientedRectContact(x, z, foot, r)) return false;
    return true;
  }

  place(kind: SceneryPost["kind"], x: number, z: number, height: number): SceneryPost | undefined {
    if (!this.clear(kind, x, z)) return;
    return this.insert(kind, x, z, height);
  }

  private insert(kind: SceneryPost["kind"], x: number, z: number, height: number) {
    const p = { kind, x, z, height, down: false };
    const reach = shapes[kind].space + maxSpace;
    this.cover(x, z, reach, reach, cell => cell.posts.push(p));
    this.posts.push(p);
    return p;
  }

  nearby(kind: SceneryPost["kind"], x: number, z: number, distance: number) {
    const cell = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!cell) return;
    for (const p of cell.posts) {
      if (p.kind === kind && (p.x - x) ** 2 + (p.z - z) ** 2 <= distance ** 2) return p;
    }
  }

  resolve(pos: Vector3, radius: number, vel: Vector3, baseY: number) {
    const cell = this.cells.get(key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL)));
    if (!cell) return 0;
    let impact = 0;
    for (const p of cell.posts) {
      if (p.down || baseY >= p.height) continue;
      const dx = pos.x - p.x, dz = pos.z - p.z, d2 = dx * dx + dz * dz;
      // Standing breakables use the same car reach as StreetLights.knock.
      const reach = Math.min(radius + shapes[p.kind].radius, p.kind === "lamp" ? 1.4 : Infinity);
      if (d2 >= reach * reach) continue;
      const distance = Math.sqrt(d2);
      const speed = distance ? 0 : Math.hypot(vel.x, vel.z);
      const nx = distance ? dx / distance : speed ? -vel.x / speed : 1;
      const nz = distance ? dz / distance : speed ? -vel.z / speed : 0;
      pos.x = p.x + nx * reach;
      pos.z = p.z + nz * reach;
      const inward = -(vel.x * nx + vel.z * nz);
      if (inward > 0) {
        impact = Math.max(impact, inward);
        vel.x += 1.4 * inward * nx;
        vel.z += 1.4 * inward * nz;
      }
    }
    return impact;
  }
}
