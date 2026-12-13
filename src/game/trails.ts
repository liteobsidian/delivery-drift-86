import * as THREE from "three";
import type { Car } from "./car";

class Ribbons {
  private cursor = 0;
  private readonly positions: THREE.BufferAttribute;
  private readonly born: THREE.BufferAttribute;
  readonly mesh: THREE.Mesh;
  readonly clock = { value: 0 };
  constructor(
    private capacity: number,
    life: number,
    neon: boolean,
  ) {
    this.positions = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.born = new THREE.BufferAttribute(new Float32Array(capacity * 4).fill(-100), 1).setUsage(
      THREE.DynamicDrawUsage,
    );
    const geometry = new THREE.BufferGeometry()
      .setAttribute("position", this.positions)
      .setAttribute("birth", this.born);
    const edges = [],
      indices = [];
    for (let i = 0; i < capacity * 4; i += 4) {
      edges.push(-1, 1, -1, 1);
      indices.push(i, i + 1, i + 2, i + 1, i + 2, i + 3);
    }
    geometry.setAttribute("edge", new THREE.Float32BufferAttribute(edges, 1));
    geometry.setIndex(indices);
    const material = new THREE.ShaderMaterial({
      uniforms: { time: this.clock, life: { value: life } },
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: neon ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        uniform float time, life;
        attribute float birth,edge;
        varying float alpha, u;
        void main(){
          u=edge;
          alpha=clamp(1.-(time-birth)/life,0.,1.);
          gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying float alpha,u;
        void main(){
          float t=abs(u);
          ${
            neon
              ? `
            vec3 tint=mix(vec3(.02,.38,1.),vec3(.69,1.,1.),1.-smoothstep(.0,.17,t));
            gl_FragColor=vec4(tint,alpha*(.65*(1.-t)*(1.-t)+.64*(1.-smoothstep(.06,.17,t))));
          `
              : `
            gl_FragColor=vec4(.025,.028,.034,min(.56,alpha)*(1.-smoothstep(.72,1.,t))*(.92+.08*cos(t*24.)));
          `
          }
        }`,
    });
    material.forceSinglePass = true;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }
  reset() {
    this.cursor = 0;
    this.clock.value = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }
  add(a: THREE.Vector3, b: THREE.Vector3, offset: THREE.Vector3) {
    const index = (this.cursor++ % this.capacity) * 4;
    for (let j = 0; j < 4; j++) {
      const p = j < 2 ? a : b;
      const k = j % 2 ? 1 : -1;
      this.positions.setXYZ(index + j, p.x + k * offset.x, p.y + k * offset.y, p.z + k * offset.z);
      this.born.setX(index + j, this.clock.value);
    }
    this.positions.needsUpdate = this.born.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.min(this.capacity, this.cursor) * 6);
  }
}

export class Trails {
  private readonly rubber = new Ribbons(960, 8, false);
  private readonly light = new Ribbons(96, 0.34, true);
  private readonly previous = Array.from({ length: 4 }, () => new THREE.Vector3());
  private readonly point = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private lastMark = false;
  private lastBoost = false;
  readonly group = new THREE.Group();
  constructor() {
    this.group.add(this.rubber.mesh, this.light.mesh);
  }
  reset() {
    this.lastMark = this.lastBoost = false;
    this.rubber.reset();
    this.light.reset();
  }
  step(car: Car, dt: number, motion: boolean) {
    this.rubber.clock.value += dt;
    this.light.clock.value += dt;
    const c = Math.cos(car.heading),
      s = Math.sin(car.heading);
    const slip = Math.abs(car.vel.x * c - car.vel.z * s);
    const mark = !car.replayAirborne && !car.isFlipping && (slip > 4.6 || (car.braking && car.speed > 12));
    const boost = motion && car.boosting && car.speed > 3;
    const bounds = car.trafficFootprint;
    for (let i = 0; i < 4; i++) {
      const neon = i > 1;
      const across = (i % 2 ? 1 : -1) * bounds.halfWidth * (neon ? 0.81 : 0.84);
      const back = bounds.halfLength * (neon ? 0.98 : 0.62);
      const p = this.point.set(
        car.pos.x - back * s + across * c,
        car.airY + (neon ? 0.58 : 0.054),
        car.pos.z - back * c - across * s,
      );
      const last = this.previous[i];
      if (p.distanceToSquared(last) < 5) {
        if (neon && boost && this.lastBoost) {
          this.light.add(last, p, this.offset.set(0, 0.23, 0));
          this.light.add(last, p, this.offset.set(0.092 * c, 0, -0.092 * s));
        }
        if (!neon && mark && this.lastMark) this.rubber.add(last, p, this.offset.set(c * 0.136, 0, -s * 0.136));
      }
      last.copy(p);
    }
    this.lastMark = mark;
    this.lastBoost = boost;
  }
}
