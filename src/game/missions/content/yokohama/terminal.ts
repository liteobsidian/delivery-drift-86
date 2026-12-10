import * as THREE from "three";
import { circleOrientedRectContact } from "../../../city-building-layout";
import type { CityLayout } from "../../../map-layouts";
import { TICKS_PER_SECOND } from "../../delivery";
import type { PointXZ } from "../../types";

export interface TerminalWindowDef extends PointXZ {
  heading: number;
  width: number;
  levelRoadId: string;
  closedSeconds: number;
  openSeconds: number;
}

export class TerminalWindow {
  readonly kind = "terminal" as const;
  readonly group = new THREE.Group();
  readonly waitPoint: PointXZ;
  private readonly arm = new THREE.Group();
  private readonly wall;
  private readonly lamp: THREE.MeshStandardMaterial;
  private readonly closedTicks: number;
  private readonly cycleTicks: number;
  private closedLayout?: CityLayout;
  private tick = 0;

  constructor(readonly definition: TerminalWindowDef) {
    const { x, z, heading, width, openSeconds, closedSeconds } = definition;
    this.closedTicks = closedSeconds * TICKS_PER_SECOND;
    this.cycleTicks = (closedSeconds + openSeconds) * TICKS_PER_SECOND;
    this.waitPoint = { x: x - Math.sin(heading) * 5, z: z - Math.cos(heading) * 5 };
    this.wall = { x, z, width, depth: 0.6, rotation: -heading };
    this.group.name = "y-terminal-window";
    this.group.position.set(x, 0, z);
    this.group.rotation.y = heading;
    this.arm.name = "terminal-lift-arm";
    this.group.add(this.arm);
    const steel = new THREE.MeshStandardMaterial({ color: 0x414b51 });
    const warning = new THREE.MeshStandardMaterial({ color: 0xf3c95d });
    const dark = new THREE.MeshStandardMaterial({ color: 0x141d25 });
    this.lamp = new THREE.MeshStandardMaterial({ color: 0x8b1115, emissive: 0xff1616, emissiveIntensity: 1.8 });
    const box = (root: THREE.Group, material: THREE.Material, px: number, y: number, w: number, h: number, d: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(px, y, 0);
      root.add(mesh);
    };
    for (const side of [-1, 1]) {
      box(this.group, steel, side * (width / 2 + 0.23), 1.8, 0.37, 3.6, 0.46);
      box(this.group, this.lamp, side * (width / 2 + 0.28), 2.9, 0.35, 0.36, 0.59);
    }
    const panelWidth = width / 12;
    for (let panel = 0; panel < 12; panel++) {
      box(this.arm, panel % 2 ? dark : warning, (panel - 5.5) * panelWidth, 0, panelWidth, 0.26, 0.37);
    }
    this.refresh();
  }

  get status(): { closed: boolean; seconds: number } {
    const closed = this.tick < this.closedTicks;
    return { closed, seconds: Math.ceil(((closed ? this.closedTicks : this.cycleTicks) - this.tick) / TICKS_PER_SECOND) };
  }

  onApproach(point: PointXZ): boolean {
    const { x, z, heading } = this.definition;
    return (point.x - x) * Math.sin(heading) + (point.z - z) * Math.cos(heading) < 0;
  }

  navigationLayout(layout: CityLayout): CityLayout {
    if (!this.status.closed) return layout;
    this.closedLayout ??= { ...layout, roads: layout.roads.filter(road => road.id !== this.definition.levelRoadId) };
    return this.closedLayout;
  }

  reset(): void {
    this.tick = 0;
    this.refresh();
  }

  update(dt: number): void {
    this.tick = (this.tick + Math.round(dt * TICKS_PER_SECOND)) % this.cycleTicks;
    this.refresh();
  }

  private refresh(): void {
    const closed = this.status.closed;
    this.arm.position.y = closed ? 1.05 : 4.7;
    this.lamp.emissive.setHex(closed ? 0xff1616 : 0x3aff82);
    this.lamp.color.setHex(closed ? 0x8b1115 : 0x207341);
  }

  collide(pos: THREE.Vector3, radius: number, vel: THREE.Vector3, height: number): number {
    if (!this.status.closed || height > 2.2) return 0;
    const contact = circleOrientedRectContact(pos.x, pos.z, radius, this.wall);
    if (!contact) return 0;
    const normalSpeed = vel.x * contact.nx + vel.z * contact.nz;
    pos.x += contact.nx * contact.penetration;
    pos.z += contact.nz * contact.penetration;
    if (normalSpeed >= 0) return 0;
    vel.x -= 1.45 * normalSpeed * contact.nx;
    vel.z -= 1.45 * normalSpeed * contact.nz;
    return -normalSpeed;
  }
}
