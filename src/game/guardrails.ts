import * as THREE from "three";
import { abutments, deck, deckHeight, type DeckPoint } from "./deck";
import type { CityLayout } from "./map-layouts";
import type { MovableBridge } from "./movable-bridge";

interface Panel {
  a: DeckPoint;
  b: DeckPoint;
  length: number;
  dx: number;
  dz: number;
  open: boolean;
  movable: boolean;
  index: number;
  broken?: { age: number; vx: number; vz: number };
}

const lerp = (a: DeckPoint, b: DeckPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
  y: a.y + (b.y - a.y) * t,
});
const cell = (x: number, z: number) => Math.floor(x / 12) * 65536 + Math.floor(z / 12);
const pieces = [0x87919b, 0xcdd4da, 0x596573, 0xff842f];

// A panel can be torn off its posts. The concrete below it stays solid.
export class Guardrails {
  readonly mesh: THREE.InstancedMesh;
  private grid = new Map<number, Panel[]>();
  private broken = new Set<Panel>();
  private movable: Panel[] = [];
  private hidden = false;
  private part = new THREE.Object3D();

  constructor(
    layout: CityLayout,
    private bridge?: MovableBridge,
  ) {
    const panels: Panel[] = [];
    for (const road of layout.roads) {
      if (!road.elevations?.some((y) => y >= (road.landings ? 0.5 : 2.6))) continue;
      const { sections, spans } = deck(road);
      const movable = road.id === layout.movableBridge?.roadId;
      const others = layout.roads.filter((r) => r !== road && r.elevations);
      const span = (from: DeckPoint, to: DeckPoint, open: boolean, wall = false) => {
        const n = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 4);
        for (let i = 0; i < n; i++) {
          const a = lerp(from, to, i / n),
            b = lerp(from, to, (i + 1) / n),
            mid = lerp(a, b, 0.5);
          if (Math.max(a.y, b.y) < 0.22) continue;
          // A branch can interrupt the rail without opening a hole in the concrete below.
          const wallOnly =
            wall ||
            mid.y < (road.landings ? 0.25 : 0.55) ||
            others.some(
              (other) => Math.abs((deckHeight(other, mid.x, mid.z) ?? -10) - mid.y) < (road.landings ? 0.12 : 1.55),
            );
          const length = Math.hypot(b.x - a.x, b.z - a.z);
          if (length < 0.01) continue;
          const panel: Panel = {
            a,
            b,
            length,
            dx: (b.x - a.x) / length,
            dz: (b.z - a.z) / length,
            open,
            movable,
            index: wallOnly ? -1 : panels.length,
          };
          if (!wallOnly) {
            panels.push(panel);
            if (movable) this.movable.push(panel);
          }
          for (let x = -1; x <= 1; x++)
            for (let z = -1; z <= 1; z++) {
              const key = cell(mid.x + x * 12, mid.z + z * 12);
              const list = this.grid.get(key) ?? [];
              list.push(panel);
              this.grid.set(key, list);
            }
        }
      };
      for (let i = 1; i < sections.length; i++)
        for (const side of [0, 2]) {
          span(sections[i - 1][side], sections[i][side], movable || !!road.openSpans?.includes(spans[i - 1]));
        }
      for (const i of [0, sections.length - 1]) {
        if (i === 0 ? road.joints?.start : road.joints?.end) continue;
        const open = movable || !!road.openSpans?.includes(spans[i === 0 ? 0 : i - 1]);
        span(sections[i][0], sections[i][2], open);
      }
      for (const i of abutments(road)) span(sections[i][0], sections[i][2], false, true);
    }
    const steel = new THREE.MeshStandardMaterial({ roughness: 0.43, metalness: 0.28 });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), steel, panels.length * pieces.length);
    this.mesh.name = "bridge-guardrails";
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    for (const p of panels) {
      pieces.forEach((color, i) => this.mesh.setColorAt(p.index * pieces.length + i, new THREE.Color(color)));
      this.paint(p);
    }
    this.update(0);
  }

  private paint(p: Panel) {
    const t = p.broken?.age ?? 0;
    const hide = (p.movable && this.hidden) || t > 1.3;
    const { a, b, length } = p,
      part = this.part;
    const pitch = Math.atan2(b.y - a.y, length);
    const yaw = Math.atan2(-p.dz, p.dx);
    const piece = (i: number, u: number, y: number, w: number, h: number, d: number) => {
      part.position.set(
        a.x + p.dx * u + (p.broken?.vx ?? 0) * t,
        a.y + ((b.y - a.y) * u) / length + y + 3 * t - 9 * t * t,
        a.z + p.dz * u + (p.broken?.vz ?? 0) * t,
      );
      part.rotation.set(3 * t, yaw + 2 * t, (i < 2 ? pitch : 0) + t, "YXZ");
      part.scale.set(hide ? 0 : w, hide ? 0 : h, hide ? 0 : d);
      part.updateMatrix();
      this.mesh.setMatrixAt(p.index * pieces.length + i, part.matrix);
    };
    piece(0, length * 0.5, 0.54, length / Math.cos(pitch) + 0.04, 0.22, 0.14);
    piece(1, length * 0.5, 0.86, length / Math.cos(pitch) + 0.04, 0.1, 0.17);
    piece(2, length * 0.5, 0.49, 0.136, 0.93, 0.125);
    piece(3, length * 0.5, 0.97, 0.22, 0.12, 0.17);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number) {
    const hidden = !!this.bridge?.status.closed;
    if (hidden !== this.hidden) {
      this.hidden = hidden;
      for (const panel of this.movable) this.paint(panel);
    }
    for (const panel of this.broken) {
      if (panel.broken!.age > 1.3) continue;
      panel.broken!.age += dt;
      this.paint(panel);
    }
  }

  reset() {
    for (const panel of this.broken) {
      panel.broken = undefined;
      this.paint(panel);
    }
    this.broken.clear();
    this.update(0);
  }

  // A missing surface sample is not a crash. The centre of the car must
  // actually travel through an opening torn out of the rail at its own level.
  crossedBreach(x: number, z: number, to: THREE.Vector3, y: number) {
    for (const panel of this.broken) {
      const { a, dx, dz, length } = panel;
      const start = (x - a.x) * dz - (z - a.z) * dx;
      const end = (to.x - a.x) * dz - (to.z - a.z) * dx;
      if (start * end > 0 || start === end) continue;
      const t = start / (start - end);
      const u = (x + (to.x - x) * t - a.x) * dx + (z + (to.z - z) * t - a.z) * dz;
      if (u < -0.06 || u > length + 0.06) continue;
      if (Math.abs(y - lerp(a, panel.b, u / length).y) < 0.7) return true;
    }
    return false;
  }

  resolve(pos: THREE.Vector3, radius: number, vel: THREE.Vector3, y: number) {
    let impact = 0;
    const nearby = this.grid.get(cell(pos.x, pos.z));
    if (!nearby) return 0;
    for (const p of nearby) {
      if (p.movable && this.bridge?.status.closed) continue;
      const { a, b, dx, dz, length } = p;
      const u = Math.max(0, Math.min(length, (pos.x - a.x) * dx + (pos.z - a.z) * dz));
      const x = pos.x - a.x - u * dx,
        z = pos.z - a.z - u * dz;
      const distance2 = x * x + z * z;
      if (distance2 > radius * radius) continue;
      const level = y - (a.y + (u / length) * (b.y - a.y));
      const below = level < -0.75 || (y < 0.05 && level < -0.22);
      if (level > 1.05 || (below ? p.open && level < -2.35 : p.index < 0 || !!p.broken)) continue;
      const distance = Math.sqrt(distance2);
      const nx = distance ? x / distance : -dz,
        nz = distance ? z / distance : dx;
      const inward = -(vel.x * nx + vel.z * nz);
      impact = Math.max(impact, inward);
      // A sideswipe at racing speed should scrape along the rail, not tear it out.
      if (!below && inward >= 15) {
        for (const other of nearby) {
          if (other.index < 0 || other.broken || other.movable !== p.movable) continue;
          const mid = lerp(other.a, other.b, 0.5);
          if (Math.hypot(mid.x - pos.x, mid.z - pos.z, mid.y - y) > 4.4) continue;
          other.broken = { age: 0, vx: vel.x * 0.34, vz: vel.z * 0.34 };
          this.broken.add(other);
        }
        vel.multiplyScalar(0.81);
        continue;
      }
      pos.x += nx * (radius - distance);
      pos.z += nz * (radius - distance);
      if (inward > 0) {
        vel.x += nx * inward * 1.17;
        vel.z += nz * inward * 1.17;
      }
    }
    return impact;
  }
}
