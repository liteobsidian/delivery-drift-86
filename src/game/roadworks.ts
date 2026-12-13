import * as THREE from "three";
import type { CityLayout } from "./map-layouts";
import type { RoadSpatialIndex } from "./road-spatial-index";
import type { Ramp } from "./ramps";
import type { Car } from "./car";
import { REFLECTED } from "./pavement";

type Item = { x: number; z: number; yaw: number; barrier: boolean; hit: boolean };
type Piece = { type: number; position: THREE.Vector3; velocity: THREE.Vector3; spin: number; yaw: number; age: number };

export function streetObjects(layout: CityLayout, index: RoadSpatialIndex, ramps: Ramp[]) {
  const objects: Item[] = [];
  for (const [ri, road] of layout.roads.entries())
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1],
        b = road.points[i];
      const distance = Math.hypot(b.x - a.x, b.z - a.z);
      if (distance < 24 || road.elevations?.[i - 1] || road.elevations?.[i] || road.width < 12) continue;
      const dx = (b.x - a.x) / distance,
        dz = (b.z - a.z) / distance;
      const side = (ri + i) % 2 ? 1 : -1;
      for (let j = 0; j < 4; j++) {
        const along = distance * 0.43 + j * 2.35;
        const offset = side * (road.width / 2 - (j === 3 ? 0.85 : 1.65 - j * 0.28));
        const x = a.x + along * dx - offset * dz,
          z = a.z + along * dz + offset * dx;
        if (index.covers(x, z, 1.8, road) || ramps.some((r) => Math.hypot(x - r.x, z - r.z) < 8)) continue;
        objects.push({ x, z, barrier: j === 3, yaw: Math.atan2(-dz, dx), hit: false });
      }
    }
  return objects;
}

// Each item has a fixed slot per component. Only dislodged slots need updating.
export class Roadworks {
  readonly group = new THREE.Group();
  private readonly batches: THREE.InstancedMesh[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly flying = new Map<number, Piece[]>();
  private readonly offsets = [0, 0.38, 0.45, 0.26, 0.61, 0.41];
  constructor(readonly items: Item[]) {
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const parts = [
      box(0.52, 0.08, 0.52),
      new THREE.CylinderGeometry(0.047, 0.19, 0.68, 10),
      new THREE.CylinderGeometry(0.096, 0.124, 0.12, 10),
      box(2.15, 0.48, 0.56),
      box(2.15, 0.26, 0.38),
      box(1.05, 0.72, 0.4),
    ];
    const colors = [0x202327, 0xff530f, 0xfffbea, 0xf84218, 0xf4ebcf, 0xff561a];
    for (const [type, geo] of parts.entries()) {
      const mat = new THREE.MeshStandardMaterial({
        color: colors[type],
        roughness: 0.62,
        emissive: colors[type],
        emissiveIntensity: type === 2 || type === 4 ? 0.35 : 0.085,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.layers.enable(REFLECTED);
      mesh.receiveShadow = true;
      this.batches.push(mesh);
      this.group.add(mesh);
    }
    this.reset();
  }

  private place(
    type: number,
    index: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    spin: number,
    visible = true,
  ) {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, yaw, spin);
    this.dummy.scale.setScalar(visible ? 1 : 0);
    this.dummy.updateMatrix();
    const mesh = this.batches[type];
    mesh.setMatrixAt(index, this.dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this.flying.clear();
    this.items.forEach((item, i) => {
      item.hit = false;
      this.offsets.forEach((y, k) =>
        this.place(k, i, item.x, y + 0.04, item.z, item.yaw, 0, item.barrier ? k === 3 || k === 4 : k < 3),
      );
    });
  }

  strike(car: Car, fromX: number, fromZ: number) {
    const speed = car.vel.length();
    if (car.airY > 0.78 || car.isFlipping || speed < 1) return;
    const dx = car.pos.x - fromX,
      dz = car.pos.z - fromZ;
    const s = Math.sin(car.heading),
      c = Math.cos(car.heading);
    const { halfWidth, halfLength } = car.trafficFootprint;
    for (const [i, item] of this.items.entries()) {
      if (
        item.hit ||
        Math.abs(item.x - car.pos.x) > 4 + Math.abs(dx) ||
        Math.abs(item.z - car.pos.z) > 4 + Math.abs(dz)
      )
        continue;
      const t = THREE.MathUtils.clamp(((item.x - fromX) * dx + (item.z - fromZ) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = item.x - fromX - dx * t,
        z = item.z - fromZ - dz * t;
      const dot = Math.abs(Math.sin(item.yaw) * s + Math.cos(item.yaw) * c);
      const side = item.barrier ? 0.26 + 0.82 * dot : 0.19;
      const end = item.barrier ? 0.26 + 0.82 * Math.sqrt(Math.max(0, 1 - dot * dot)) : 0.19;
      if (Math.abs(x * c - z * s) > halfWidth + side || Math.abs(x * s + z * c) > halfLength + end) continue;
      item.hit = true;
      const split = item.barrier && speed >= 11;
      const types = item.barrier ? (split ? [3, 4, 5] : [3, 4]) : [0, 1, 2];
      this.flying.set(
        i,
        types.map((type, k) => {
          const impulse = split ? k - 1 : 0;
          return {
            type,
            position: new THREE.Vector3(item.x, 0.08, item.z),
            yaw: item.yaw,
            spin: 0,
            age: 0,
            velocity: new THREE.Vector3(
              car.vel.x * 0.52 + impulse * 3 * c,
              Math.min(7, speed * 0.3) + impulse,
              car.vel.z * 0.52 - impulse * 3 * s,
            ),
          };
        }),
      );
      car.vel.multiplyScalar(item.barrier ? 0.83 : 0.987);
      if (item.barrier && speed > 5)
        car.damageCar(Math.min(9, (speed - 5) * 0.37), item.x - car.pos.x, item.z - car.pos.z);
      return item;
    }
  }

  update(dt: number) {
    for (const [i, pieces] of this.flying) {
      const split = pieces[0].type === 3 && pieces.length === 3;
      for (const p of pieces) {
        p.age += dt;
        p.velocity.y -= 17 * dt;
        p.position.addScaledVector(p.velocity, dt);
        const floor = split ? 0.33 : 0.21;
        if (p.position.y < floor && p.velocity.y < 0) {
          p.position.y = floor;
          p.velocity.multiplyScalar(0.62);
          p.velocity.y *= -0.5;
        }
        p.spin += (dt * 6) / (1 + p.age * 2);
        const offset = split ? 0 : this.offsets[p.type] - 0.24;
        const { x, y, z } = p.position;
        this.place(
          p.type,
          i,
          x - Math.cos(p.yaw) * Math.sin(p.spin) * offset,
          y + Math.cos(p.spin) * offset,
          z + Math.sin(p.yaw) * Math.sin(p.spin) * offset,
          p.yaw,
          p.spin,
        );
      }
      if (pieces[0].age > 2.25) this.flying.delete(i);
    }
  }
}
