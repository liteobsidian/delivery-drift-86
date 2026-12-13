import * as THREE from "three";
import { circleOrientedRectContact } from "./city-building-layout";
import type { CityLayout } from "./map-layouts";
import { TICKS_PER_SECOND } from "./missions/delivery";
import type { PointXZ } from "./missions/types";

export interface MovableBridgeDef {
  roadId: string;
  centerX: number;
  minZ: number;
  maxZ: number;
  deckHeight: number;
  width: number;
  approachIds: readonly [south: string, north: string];
  initialClosed: boolean;
  closedSeconds: number;
  openSeconds: number;
}

export class MovableBridge {
  readonly kind = "bridge" as const;
  readonly group = new THREE.Group();
  readonly waitPoint: PointXZ;
  private readonly leaves: THREE.Group[] = [];
  private readonly raisedRails: THREE.Mesh[] = [];
  private readonly barriers: THREE.Mesh[] = [];
  private closedLayout?: CityLayout;
  private tick = 0;

  constructor(readonly config: MovableBridgeDef) {
    const { centerX: x, width, deckHeight, minZ, maxZ } = config;
    this.waitPoint = { x, z: minZ - 6 };
    this.group.name = "movable-neva-bridge";
    const halfLength = (maxZ - minZ) / 2;
    const steel = new THREE.MeshStandardMaterial({ color: 0x3f7064, roughness: 0.63 });
    const deck = new THREE.MeshStandardMaterial({ color: 0x565c60, roughness: 0.9 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xc3b89c, roughness: 0.8 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x9b8d7f, roughness: 0.8 });
    const safety = new THREE.MeshStandardMaterial({ color: 0xc34431 });
    const box = (parent: THREE.Object3D, mat: THREE.Material, size: [number, number, number], at: [number, number, number]) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
      mesh.position.set(...at);
      mesh.receiveShadow = mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    for (const [index, boundary] of [minZ, maxZ].entries()) {
      const direction = index === 0 ? 1 : -1;
      const hinge = new THREE.Group();
      hinge.position.set(x, deckHeight, boundary);
      const center = direction * halfLength / 2;
      box(hinge, deck, [width, 0.62, halfLength], [0, -0.3, center]);
      box(hinge, paint, [0.11, 0.025, halfLength], [0, 0.025, center]);
      for (const side of [-1, 1]) {
        const offset = side * (width / 2 - 0.18);
        this.raisedRails.push(box(hinge, steel, [0.27, 0.20, halfLength], [offset, 1, center]));
        for (let distance = 0.3; distance < halfLength; distance += 1.65) {
          this.raisedRails.push(box(hinge, steel, [0.12, 1, 0.12], [offset, 0.5, direction * distance]));
        }
        box(this.group, stone, [2, deckHeight + 1.1, 3.6], [x + offset, (deckHeight + 1.1) / 2, boundary - direction * 0.6]);
      }
      this.barriers.push(box(this.group, safety, [width, 0.27, 0.4], [x, deckHeight + 0.8, boundary - direction * 2.5]));
      this.group.add(hinge);
      this.leaves.push(hinge);
    }
    this.reset();
  }

  get definition() { return { levelRoadId: this.config.approachIds[0] }; }

  onApproach(point: PointXZ): boolean { return point.z < this.config.minZ; }

  get status(): { closed: boolean; seconds: number } {
    const { initialClosed, openSeconds, closedSeconds } = this.config;
    const first = (initialClosed ? closedSeconds : openSeconds) * TICKS_PER_SECOND;
    const second = this.tick >= first;
    const closed = initialClosed !== second;
    const until = second ? first + (closed ? closedSeconds : openSeconds) * TICKS_PER_SECOND : first;
    return { closed, seconds: Math.ceil((until - this.tick) / TICKS_PER_SECOND) };
  }

  navigationLayout(layout: CityLayout): CityLayout {
    if (!this.status.closed) return layout;
    this.closedLayout ??= { ...layout, roads: layout.roads.filter(road => road.id !== this.config.roadId) };
    return this.closedLayout;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.tick = (this.tick + Math.round(dt * TICKS_PER_SECOND))
      % ((this.config.openSeconds + this.config.closedSeconds) * TICKS_PER_SECOND);
    this.refresh();
  }

  reset(): void {
    this.tick = 0;
    this.refresh();
  }

  private refresh(): void {
    const { closed } = this.status;
    const { initialClosed, closedSeconds, openSeconds } = this.config;
    const sinceClose = this.tick / TICKS_PER_SECOND - (initialClosed ? 0 : openSeconds);
    const alreadyRaisedAtStart = initialClosed && sinceClose < 1;
    const lift = closed ? Math.min(alreadyRaisedAtStart ? 1 : sinceClose, closedSeconds - sinceClose, 1) : 0;
    for (const [i, leaf] of this.leaves.entries()) leaf.rotation.x = (i === 0 ? -1 : 1) * 1.02 * Math.max(0, lift);
    for (const rail of this.raisedRails) rail.visible = closed;
    for (const barrier of this.barriers) barrier.visible = closed;
  }

  collide(pos: THREE.Vector3, radius: number, vel: THREE.Vector3, baseY: number): number {
    if (!this.status.closed || baseY > this.config.deckHeight + 1.3) return 0;
    let impact = 0;
    for (const barrier of this.barriers) {
      const contact = circleOrientedRectContact(pos.x, pos.z, radius, {
        x: barrier.position.x, z: barrier.position.z, width: this.config.width, depth: 0.4, rotation: 0,
      });
      if (!contact) continue;
      pos.x += contact.nx * contact.penetration;
      pos.z += contact.nz * contact.penetration;
      const speed = vel.x * contact.nx + vel.z * contact.nz;
      if (speed >= 0) continue;
      vel.x -= 1.3 * speed * contact.nx;
      vel.z -= 1.3 * speed * contact.nz;
      impact = Math.max(impact, -speed);
    }
    return impact;
  }
}
