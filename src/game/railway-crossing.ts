import * as THREE from "three";
import type { Vector3 } from "three";
import { circleOrientedRectContact } from "./city-building-layout";
import type { CityLayout } from "./map-layouts";
import { TICKS_PER_SECOND } from "./missions/delivery";

export interface RailwayCrossingDef {
  x: number;
  z: number;
  width: number;
  minX: number;
  maxX: number;
  openSeconds: number;
  closedSeconds: number;
  isolated?: boolean;
  levelRoadId?: string;
}

const FENCE_OFFSET = 5.2;
const FENCE_DEPTH = 0.6;
const FENCE_HEIGHT = 2.4;
const WAGON_SPACING = 14;
const WAGON_WIDTH = 13.3;
const TRAIN_FRONT = 6.695;
const TRAIN_HEIGHT = 4.05;

export class RailwayCrossing {
  readonly kind = "railway" as const;
  readonly group = new THREE.Group();
  private readonly train = new THREE.Group();
  private readonly trainRear: number;
  private readonly arms: { mesh: THREE.Group; direction: number }[] = [];
  private readonly lamps: THREE.MeshStandardMaterial[] = [];
  private readonly openTicks: number;
  private readonly cycleTicks: number;
  private closedLayout?: CityLayout;
  readonly waitPoint: { x: number; z: number };
  private readonly fences: { x: number; z: number; width: number; depth: number; rotation: number; height: number }[] = [];
  private tick = 0;

  constructor(readonly definition: RailwayCrossingDef) {
    const { x, z, width, minX, maxX, openSeconds, closedSeconds, isolated } = definition;
    this.waitPoint = { x, z: z - FENCE_OFFSET - 2 };
    this.openTicks = openSeconds * TICKS_PER_SECOND;
    this.cycleTicks = this.openTicks + closedSeconds * TICKS_PER_SECOND;
    this.group.name = "railway-crossing";
    this.train.name = "railway-train";
    this.group.add(this.train);
    const material = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.76 });
    const dark = material(0x424650), silver = material(0xa6a7a6), ballast = material(0x56514c);
    const concrete = material(0x757570), safety = material(0xf4ca45);
    const red = material(0x9c2023), white = material(0xeee7d9), glass = material(0x304755);
    const box = (parent: THREE.Object3D, mat: THREE.Material, bx: number, by: number, bz: number,
      w: number, h: number, d: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(bx, by, bz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const middle = (minX + maxX) / 2, span = maxX - minX;
    const postPositions: Vector3[] = [];
    box(this.group, ballast, middle, 0.025, z, span, 0.05, 5);
    for (const sign of [-1, 1]) {
      box(this.group, silver, middle, 0.09, z + sign * 0.85, span, 0.077, 0.083);
      const barrierZ = z + sign * FENCE_OFFSET;
      const spans = isolated ? [[minX, maxX]] : [[minX, x - width / 2], [x + width / 2, maxX]];
      for (const [left, right] of spans) {
        const center = (left + right) / 2;
        this.fences.push({ x: center, z: barrierZ, width: right - left, depth: FENCE_DEPTH, rotation: 0, height: FENCE_HEIGHT });
        box(this.group, concrete, center, 0.66, barrierZ, right - left, 1.32, FENCE_DEPTH);
        box(this.group, dark, center, 2.18, barrierZ, right - left, 0.10, 0.12);
        box(this.group, dark, center, 1.78, barrierZ, right - left, 0.10, 0.12);
        for (let post = left + 0.16; post < right; post += 4) {
          postPositions.push(new THREE.Vector3(post, 1.73, barrierZ));
        }
      }
      if (isolated) continue;
      const lamp = material(0x2d0b0c);
      this.lamps.push(lamp);
      for (const direction of [-1, 1]) {
        const base = x - direction * (width / 2 + 0.14);
        box(this.group, safety, base, 0.55, barrierZ, 0.42, 1.12, 0.53);
        box(this.group, dark, base, 1.9, barrierZ, 0.12, 1.25, 0.13);
        box(this.group, dark, base, 2.55, barrierZ, 0.8, 0.36, 0.24);
        for (const side of [-1, 1]) {
          box(this.group, lamp, base + 0.18 * side, 2.55, barrierZ + sign * 0.13, 0.21, 0.21, 0.07);
        }
        const arm = new THREE.Group();
        arm.position.set(base, 1.08, barrierZ);
        this.arms.push({ mesh: arm, direction });
        this.group.add(arm);
        const stripes = 7, segment = (width / 2 + 0.14) / stripes;
        for (let stripe = 0; stripe < stripes; stripe++) {
          box(arm, stripe % 2 ? white : red, direction * (stripe + 0.5) * segment, 0, 0, segment, 0.16, 0.12);
        }
      }
    }
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.32, 0.12), dark, postPositions.length);
    const transform = new THREE.Matrix4();
    postPositions.forEach((position, index) => posts.setMatrixAt(index, transform.makeTranslation(position.x, position.y, position.z)));
    posts.castShadow = true;
    this.group.add(posts);
    const wagonCount = isolated ? Math.min(4, Math.max(0, 1 + Math.floor((span - WAGON_WIDTH / 2 - TRAIN_FRONT) / WAGON_SPACING))) : 4;
    this.trainRear = wagonCount ? (wagonCount - 1) * WAGON_SPACING + WAGON_WIDTH / 2 : 0;
    for (let wagon = 0; wagon < wagonCount; wagon++) {
      const wx = -WAGON_SPACING * wagon;
      box(this.train, red, wx, 2.25, z, WAGON_WIDTH, 3.2, 3.18);
      box(this.train, silver, wx, 3.87, z, 13.1, 0.36, 3.06);
      box(this.train, dark, wx, 0.73, z, 12.2, 0.75, 2.88);
      for (const side of [-1, 1]) {
        box(this.train, white, wx, 1.55, z + side * 1.61, 13.24, 0.13, 0.045);
        for (const window of [-4.1, -2.05, 0, 2.05, 4.1]) {
          box(this.train, glass, wx + window, 2.71, z + side * 1.61, 1.43, 0.87, 0.06);
        }
      }
      if (wagon === 0) box(this.train, glass, wx + 6.67, 2.74, z, 0.05, 0.91, 2.45);
    }
    this.reset();
  }

  get status(): { closed: boolean; seconds: number } {
    const closed = this.tick >= this.openTicks;
    return { closed, seconds: Math.ceil(((closed ? this.cycleTicks : this.openTicks) - this.tick) / TICKS_PER_SECOND) };
  }

  onApproach(point: { z: number }): boolean { return point.z < this.definition.z; }

  navigationLayout(layout: CityLayout): CityLayout {
    const { levelRoadId, z, x } = this.definition;
    if (!levelRoadId || !this.status.closed) return layout;
    if (!this.closedLayout) {
      this.closedLayout = { ...layout, roads: layout.roads.flatMap(road => {
        if (road.id !== levelRoadId) return [road];
        const south = road.points.filter(point => point.z < z - FENCE_OFFSET);
        const north = road.points.filter(point => point.z > z + FENCE_OFFSET);
        return [
          { ...road, id: `${road.id}-south`, points: [...south, { x, z: z - FENCE_OFFSET }] },
          { ...road, id: `${road.id}-north`, points: [{ x, z: z + FENCE_OFFSET }, ...north] },
        ];
      }) };
    }
    return this.closedLayout;
  }

  reset(): void {
    this.tick = 0;
    this.refresh();
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.tick = (this.tick + Math.round(dt * TICKS_PER_SECOND)) % this.cycleTicks;
    this.refresh();
  }

  private refresh(): void {
    const { closed } = this.status;
    const { minX, maxX, isolated } = this.definition;
    this.train.visible = closed && this.trainRear > 0;
    const progress = Math.max(0, (this.tick - this.openTicks) / (this.cycleTicks - this.openTicks));
    this.train.position.x = THREE.MathUtils.lerp(isolated ? minX + this.trainRear : minX - 10, isolated ? maxX - TRAIN_FRONT : maxX + 54, progress);
    const comingDown = Math.min(1, (this.tick - this.openTicks) / 36);
    const goingUp = Math.min(1, (this.cycleTicks - this.tick) / 36);
    const lowered = closed ? Math.min(comingDown, goingUp) : 0;
    for (const { mesh, direction } of this.arms) mesh.rotation.z = direction * (1 - lowered) * Math.PI / 2;
    const lampsOn = closed && Math.floor(this.tick / 20) % 2 === 0;
    for (const lamp of this.lamps) lamp.emissive.setHex(lampsOn ? 0xff1010 : 0x000000);
  }

  collide(pos: THREE.Vector3, radius: number, vel: THREE.Vector3, baseY: number): number {
    const { x, z, width } = this.definition;
    if (Math.abs(pos.z - z) > FENCE_OFFSET + 2.6 + radius || baseY >= TRAIN_HEIGHT) return 0;
    const walls = this.fences.slice();
    if (this.status.closed && !this.definition.isolated) {
      for (const side of [-1, 1]) {
        // The breakaway arms stop incoming traffic while a vehicle already on the tracks can clear them.
        if (vel.z * side > 0) continue;
        walls.push({ x, z: z + side * FENCE_OFFSET, width, depth: FENCE_DEPTH, rotation: 0, height: FENCE_HEIGHT });
      }
    }
    if (this.train.visible) {
      // The collision envelope uses the same bounds and reference point as the drawn consist.
      walls.push({ x: this.train.position.x + (TRAIN_FRONT - this.trainRear) / 2, z,
        width: TRAIN_FRONT + this.trainRear, depth: 3.325, rotation: 0, height: TRAIN_HEIGHT });
    }
    let impact = 0;
    for (const wall of walls) {
      if (baseY >= wall.height || Math.abs(pos.x - wall.x) > wall.width / 2 + radius) continue;
      const contact = circleOrientedRectContact(pos.x, pos.z, radius, wall);
      if (!contact) continue;
      pos.x += contact.nx * contact.penetration;
      pos.z += contact.nz * contact.penetration;
      const normalSpeed = vel.x * contact.nx + vel.z * contact.nz;
      if (normalSpeed < 0) {
        impact = Math.max(impact, -normalSpeed);
        vel.x -= 1.4 * normalSpeed * contact.nx;
        vel.z -= 1.4 * normalSpeed * contact.nz;
      }
    }
    return impact;
  }
}
