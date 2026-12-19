import * as THREE from "three";
import type { Dent } from "./dents";

type End = "front" | "rear";
type HingePose = { loose: number; drop: number; swing: number };
export type BumperPose = Partial<Record<End, HingePose>>;
type Scrape = (x: number, y: number, z: number, strength: number) => void;

export function interpolateBumpers(a: BumperPose | undefined, b: BumperPose | undefined, t: number): BumperPose | undefined {
  if (t >= 1) return b;
  if (!a || !b) return a;
  const pose: BumperPose = {};
  for (const end of ["front", "rear"] as const) {
    const from = a[end], to = b[end];
    // Switching the support point is a discrete fracture, never interpolate through it.
    if (!from || !to || from.loose !== to.loose) pose[end] = from;
    else pose[end] = {
      loose: from.loose,
      drop: THREE.MathUtils.lerp(from.drop, to.drop, t),
      swing: THREE.MathUtils.lerp(from.swing, to.swing, t),
    };
  }
  return pose;
}

const LEFT = 1, RIGHT = 2, BOTH = LEFT | RIGHT;
const rigs = new WeakMap<THREE.Object3D, BumperRig>();
export const bumperRig = (root: THREE.Object3D) => rigs.get(root);

// Anchor each clip and the central retainer to an actual upper inboard vertex.
function brackets(hinge: THREE.Group, box: THREE.Box3, sign: number) {
  const { min, max } = box;
  const targets: THREE.Vector3[] = [];
  const inside = sign > 0 ? min.z : max.z;
  for (const x of [min.x, max.x, (min.x + max.x) / 2]) targets.push(new THREE.Vector3(x, max.y, inside));
  const points = targets.map(() => ({ rest: new THREE.Vector3(), point: new THREE.Vector3(), distance: Infinity }));
  const v = new THREE.Vector3();
  hinge.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const pos = node.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
      for (let j = 0; j < targets.length; j++) {
        const d = v.distanceToSquared(targets[j]);
        if (d >= points[j].distance) continue;
        points[j].distance = d;
        points[j].rest.copy(v);
        points[j].point.copy(v);
      }
    }
  });
  return points;
}

class Bumper {
  private readonly sign: number;
  private readonly points: ReturnType<typeof brackets>;
  private readonly surface: number[] = [];
  private readonly pose: HingePose = { loose: 0, drop: 0, swing: 0 };
  private readonly normal = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly contact = new THREE.Vector3();
  private readonly probe = new THREE.Vector3();
  private leftLoad = 0;
  private rightLoad = 0;
  private dropRate = 0;
  private swingRate = 0;
  private cooldown = 0;

  constructor(readonly end: End, private hinge: THREE.Group, private box: THREE.Box3) {
    this.sign = end === "front" ? -1 : 1;
    this.points = brackets(hinge, box, this.sign);
  }

  get hanging() { return this.pose.loose !== 0; }
  snapshot() { return { ...this.pose }; }

  // The intact corner is invariant under T(p) R T(-p). When both clips have
  // sheared the centre retainer still holds, so the lower lip pitches under.
  display(pose?: HingePose) {
    const { position, rotation, quaternion } = this.hinge;
    if (!pose?.loose) {
      position.set(0, 0, 0);
      rotation.set(0, 0, 0);
      return;
    }
    const side = pose.loose === LEFT ? -1 : 1;
    const middle = pose.loose === BOTH;
    const pivot = this.points[middle ? 2 : side < 0 ? 1 : 0].point;
    if (middle) rotation.set(this.sign * pose.drop, 0, 0);
    else rotation.set(0, -side * this.sign * pose.swing, -side * pose.drop);
    position.copy(pivot).applyQuaternion(quaternion).negate().add(pivot);
  }

  hit(dent: Dent, deform: (point: THREE.Vector3, rest: THREE.Vector3) => void, animate: boolean) {
    for (const { point, rest } of this.points) deform(point, rest);
    const { min, max } = this.box;
    const distance = Math.abs(dent.z - (this.sign > 0 ? max.z : min.z));
    const severity = dent.depth * (1 - THREE.MathUtils.smoothstep(distance, 0.1, 0.78));
    const side = (2 * dent.x - max.x - min.x) / (max.x - min.x);
    // Energy shared between clips, biased towards the hit. Repeated blows
    // accumulate fatigue even when neither would shear a fresh clip alone.
    const stress = (bias: number) => (severity * THREE.MathUtils.clamp(0.73 + bias, 0, 1) / 0.22) ** 2;
    this.leftLoad += stress(-0.88 * side);
    this.rightLoad += stress(0.88 * side);
    const loose = (this.leftLoad >= 1 ? LEFT : 0) | (this.rightLoad >= 1 ? RIGHT : 0);
    if (loose !== this.pose.loose) {
      this.pose.loose = loose;
      this.pose.drop = 0.012;
      this.pose.swing = 0;
      this.dropRate = this.swingRate = 0;
    }
    if (!this.hanging) return;
    this.sampleSurface();
    if (!animate) return this.settle();
    this.dropRate = Math.min(1.7, this.dropRate + severity * 3);
    this.swingRate = Math.min(0.9, this.swingRate + severity * 2);
    this.display(this.pose);
  }

  // Angular acceleration of a uniform bar pivoted at one end, in rad/s².
  private get gravity() {
    const { min, max } = this.box;
    const lever = this.pose.loose === BOTH ? Math.max(0.22, max.z - min.z) : max.x - min.x;
    return 1.5 * 9.81 / lever;
  }

  private get stiffness() { return this.pose.loose === BOTH ? 220 : 76; }

  settle() {
    if (!this.hanging) return;
    this.dropRate = this.swingRate = this.cooldown = 0;
    this.pose.drop = Math.min(this.pose.loose === BOTH ? 0.25 : 0.16, this.gravity / this.stiffness);
    this.pose.swing = 0;
    this.normal.set(0, 1, 0);
    this.limitToRoad(0);
  }

  // A crease can put the lowest point halfway along a curved lip. Cache the
  // deformed vertices on impact and test the road plane in the hinge frame.
  private sampleSurface() {
    this.surface.length = 0;
    const inverse = this.hinge.matrixWorld.clone().invert();
    const local = new THREE.Matrix4();
    this.hinge.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      local.multiplyMatrices(inverse, node.matrixWorld);
      const positions = node.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        this.probe.fromBufferAttribute(positions, i).applyMatrix4(local);
        this.surface.push(this.probe.x, this.probe.y, this.probe.z);
      }
    });
  }

  private clearance(height: number) {
    this.display(this.pose);
    const { quaternion, position } = this.hinge;
    const { x, y, z } = this.probe.copy(this.normal).applyQuaternion(this.inverse.copy(quaternion).invert());
    const vertices = this.surface;
    let lowest = Infinity, index = 0;
    for (let i = 0; i < vertices.length; i += 3) {
      const elevation = vertices[i] * x + vertices[i + 1] * y + vertices[i + 2] * z;
      if (elevation < lowest) {
        index = i;
        lowest = elevation;
      }
    }
    this.contact.fromArray(vertices, index).applyQuaternion(quaternion).add(position);
    return lowest + height + this.normal.dot(position);
  }

  private limitToRoad(height: number) {
    if (this.clearance(height) >= 0.008) return false;
    // Resolve contact by limiting hinge travel. Translating would tear off
    // the surviving mount. Allow a small reverse bend under suspension load.
    let low = -0.035, high = this.pose.drop;
    for (let i = 0; i < 7; i++) {
      this.pose.drop = (low + high) / 2;
      if (this.clearance(height) < 0.008) high = this.pose.drop;
      else low = this.pose.drop;
    }
    this.pose.drop = low;
    this.clearance(height);
    if (this.dropRate > 0) this.dropRate *= -0.15;
    return true;
  }

  step(body: THREE.Group, dt: number, speed: number, acceleration: number, grade: number | undefined, landing: number, scrape?: Scrape) {
    if (!this.hanging || dt <= 0) return;
    this.cooldown -= dt;
    const middle = this.pose.loose === BOTH;
    const gravity = grade === undefined ? 0 : this.gravity;
    const drag = this.sign * (0.0015 * speed * Math.abs(speed) + 0.23 * acceleration);
    this.dropRate += Math.min(1.6, landing * 0.075);
    const count = Math.ceil(Math.min(dt, 0.1) * 120);
    const h = Math.min(dt, 0.1) / count;
    for (let i = 0; i < count; i++) {
      const p = this.pose;
      this.dropRate += h * (gravity * Math.cos(p.drop) - this.stiffness * p.drop - (middle ? 9 : 5) * this.dropRate);
      p.drop = THREE.MathUtils.clamp(p.drop + this.dropRate * h, -0.035, middle ? 0.25 : 0.16);
      if (!middle) {
        this.swingRate += h * (drag - 112 * p.swing - 7 * this.swingRate);
        p.swing = THREE.MathUtils.clamp(p.swing + this.swingRate * h, -0.04, 0.06);
      }
    }
    if (grade === undefined) return this.display(this.pose);
    this.normal.set(0, Math.cos(grade), Math.sin(grade));
    const height = this.normal.y * body.position.y;
    this.normal.applyQuaternion(this.inverse.copy(body.quaternion).invert());
    if (this.limitToRoad(height) && Math.abs(speed) > 6 && this.cooldown <= 0 && scrape) {
      this.cooldown = 0.32;
      body.localToWorld(this.contact);
      scrape(this.contact.x, this.contact.y, this.contact.z, 0.5);
    }
  }
}

class BumperRig {
  private speed?: number;
  constructor(private parts: Bumper[]) {}

  neutral() { for (const part of this.parts) if (part.hanging) part.display(); }
  hit(...args: Parameters<Bumper["hit"]>) { for (const part of this.parts) part.hit(...args); }
  settle() {
    this.speed = undefined;
    for (const part of this.parts) part.settle();
  }

  step(body: THREE.Group, dt: number, speed: number, grade: number | undefined, landing: number, scrape?: Scrape) {
    const acceleration = dt > 0 ? THREE.MathUtils.clamp((speed - (this.speed ?? speed)) / dt, -30, 30) : 0;
    this.speed = speed;
    for (const part of this.parts) part.step(body, dt, speed, acceleration, grade, landing, scrape);
  }

  capture() {
    const pose: BumperPose = {};
    for (const part of this.parts) pose[part.end] = part.snapshot();
    return pose;
  }

  display(pose: BumperPose) {
    for (const part of this.parts) part.display(pose[part.end]);
  }
}

/** Called on a detached, normalized hero clone. Keep the original inner group
 * inclusive of both bumpers for showroom bounds and preserve packed GLB transforms. */
export function mountBumpers(root: THREE.Group, inner: THREE.Group) {
  const named: Record<End, THREE.Object3D[]> = { front: [], rear: [] };
  inner.traverse(node => {
    if (node === inner) return;
    const match = /^(front|rear)_bumper(?:$|[_ .-]|\d)/i.exec(node.name);
    if (!match) return;
    const end = match[1].toLowerCase() as End;
    for (let p = node.parent; p && p !== inner; p = p.parent) if (named[end].includes(p)) return;
    named[end].push(node);
  });
  const parts: Bumper[] = [];
  for (const end of ["front", "rear"] as const) {
    if (!named[end].length) continue;
    inner.updateWorldMatrix(true, true);
    const box = new THREE.Box3();
    for (const node of named[end]) box.expandByObject(node, true);
    if (box.isEmpty() || box.max.x - box.min.x < 0.6) continue;
    const frame = new THREE.Group();
    frame.matrixAutoUpdate = false;
    frame.matrix.copy(inner.matrixWorld).invert();
    inner.add(frame);
    const hinge = new THREE.Group();
    hinge.name = `${end}-bumper-mount`;
    hinge.userData.bumperMount = true;
    frame.add(hinge);
    for (const node of named[end]) {
      // Preserve the full affine transform even with a non-uniformly scaled parent.
      node.matrix.copy(node.matrixWorld);
      node.matrix.decompose(node.position, node.quaternion, node.scale);
      node.matrixAutoUpdate = false;
      hinge.add(node);
    }
    hinge.updateWorldMatrix(true, true);
    parts.push(new Bumper(end, hinge, box));
  }
  if (parts.length) rigs.set(root, new BumperRig(parts));
}
