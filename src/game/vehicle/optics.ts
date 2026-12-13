import * as THREE from "three";
import type { HeroModelKey } from "../types";

export type Civilian = "sedan" | "compact" | "suv" | "taxi";
type Vehicle = HeroModelKey | Civilian | "police";
// Half of each light cluster in normalized vehicle metres. Positive slope wraps
// the lens around the fender. Rings and segments share a single draw call.
type Lens = [x: number, y: number, depth: number, width: number, height: number, slope?: number, ring?: boolean];
interface Rig {
  front: Lens[];
  rear: Lens[];
  center?: number;
  warm?: boolean;
}
const rigs: Record<Vehicle, Rig> = {
  vaz2107turbo: {
    warm: true,
    front: [[0.51, 0.624, 2.045, 0.305, 0.114, 0.05]],
    rear: [[0.516, 0.63, 2.04, 0.335, 0.049]],
  },
  ae86: { warm: true, front: [[0.55, 0.751, 1.97, 0.167, 0.122]], rear: [[0.545, 0.78, 2.055, 0.384, 0.047]] },
  "350z": {
    front: [
      [0.65, 0.73, 1.825, 0.091, 0.073, 0.68],
      [0.65, 0.675, 1.908, 0.175, 0.024, 0.68],
    ],
    rear: [[0.652, 0.849, 2.007, 0.114, 0.102, 1.25, true]],
  },
  r34: {
    front: [[0.655, 0.69, 2.092, 0.27, 0.078, 0.45]],
    rear: [
      [0.653, 0.882, 2.139, 0.165, 0.165, 0.22, true],
      [0.45, 0.87, 2.174, 0.125, 0.125, 0.12, true],
    ],
  },
  evo: {
    front: [
      [0.64, 0.684, 2.021, 0.096, 0.088, 0.59],
      [0.505, 0.666, 2.091, 0.084, 0.06, 0.5],
    ],
    rear: [[0.646, 0.9, 2.127, 0.155, 0.069, 0.48]],
  },
  silvia: {
    front: [
      [0.64, 0.69, 1.997, 0.087, 0.078, 0.45],
      [0.52, 0.655, 2.085, 0.211, 0.023, 0.34],
    ],
    rear: [
      [0.6, 0.899, 2.13, 0.34, 0.036, 0.19],
      [0.595, 0.85, 2.142, 0.3, 0.02, 0.19],
    ],
  },
  subaru: {
    front: [
      [0.664, 0.686, 2.132, 0.071, 0.068, 1.04],
      [0.622, 0.724, 2.147, 0.149, 0.014, 0.85],
    ],
    rear: [
      [0.589, 0.851, 2.199, 0.21, 0.028, 0.38],
      [0.727, 0.877, 2.126, 0.04, 0.063, 0.8],
    ],
  },
  rx7: { front: [[0.585, 0.5, 2.091, 0.167, 0.042, 0.36]], rear: [[0.511, 0.757, 2.142, 0.274, 0.035, 0.15]] },
  supra: {
    front: [
      [0.62, 0.722, 2.016, 0.098, 0.092, 0.35],
      [0.48, 0.716, 2.082, 0.071, 0.071, 0.42],
    ],
    rear: [
      [0.615, 0.89, 2.089, 0.1, 0.1, 0.21, true],
      [0.51, 0.887, 2.101, 0.095, 0.095, 0.16, true],
    ],
  },
  r32: {
    warm: true,
    front: [
      [0.58, 0.65, 2.071, 0.102, 0.083, 0.46],
      [0.433, 0.643, 2.139, 0.061, 0.061, 0.46],
    ],
    rear: [
      [0.66, 0.731, 2.195, 0.132, 0.132, 0.14, true],
      [0.429, 0.731, 2.221, 0.132, 0.132, 0.08, true],
    ],
  },
  "supra-a90": {
    front: [
      [0.641, 0.598, 1.87, 0.155, 0.045, 1.05],
      [0.505, 0.54, 2.012, 0.258, 0.019, 0.78],
    ],
    rear: [[0.521, 0.726, 2.037, 0.364, 0.033, 0.25]],
  },
  "m4-g82": {
    center: 0.16,
    front: [
      [0.545, 0.657, 2.137, 0.094, 0.038, 0.51],
      [0.736, 0.68, 2.025, 0.117, 0.037, 0.65],
    ],
    rear: [
      [0.585, 0.887, 2.422, 0.394, 0.033, 0.44],
      [0.766, 0.883, 2.315, 0.026, 0.067, 0.71],
    ],
  },
  nsx: {
    front: [
      [0.609, 0.714, 2.018, 0.083, 0.083],
      [0.462, 0.714, 2.061, 0.083, 0.083],
    ],
    rear: [[0.608, 0.736, 2.18, 0.34, 0.057, 0.12]],
  },
  sedan: {
    warm: true,
    front: [[0.608, 0.492, 2.14, 0.229, 0.068, 0.4]],
    rear: [[0.539, 0.73, 2.002, 0.225, 0.06, 0.39]],
  },
  compact: { front: [[0.635, 0.58, 1.943, 0.232, 0.078, 0.44]], rear: [[0.664, 0.841, 1.808, 0.087, 0.158, 0.58]] },
  suv: { front: [[0.72, 0.702, 2.142, 0.265, 0.092, 0.41]], rear: [[0.696, 0.983, 2.042, 0.084, 0.176, 0.78]] },
  taxi: {
    warm: true,
    front: [[0.624, 0.519, 2.322, 0.245, 0.07, 0.45]],
    rear: [[0.556, 0.771, 1.955, 0.239, 0.066, 0.38]],
  },
  police: { front: [[0.61, 0.704, 2.222, 0.256, 0.078, 0.26]], rear: [[0.645, 0.91, 2.222, 0.151, 0.078, 0.68]] },
};

export function vehicleOptics(key: Vehicle) {
  const rig = rigs[key];
  const positions: number[] = [],
    uv: number[] = [],
    params: number[] = [],
    indices: number[] = [];
  for (const end of [-1, 1])
    for (const side of [-1, 1]) {
      const lenses = end < 0 ? rig.front : rig.rear;
      for (const [x, y, z, w, h, slope = 0, ring = false] of lenses) {
        const first = positions.length / 3;
        for (const [u, v] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const offset = u * (w * 0.5 + 0.52);
          positions.push((rig.center ?? 0) + side * (x + offset), y + v * 0.49, end * (z - offset * slope));
          uv.push(offset, v * 0.49);
          params.push(w * 0.5, h * 0.5, end, Number(ring));
        }
        indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("lens", new THREE.Float32BufferAttribute(params, 4));
  geo.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms: { braking: { value: 0 }, white: { value: new THREE.Color(rig.warm ? 0xffe6bc : 0xc2e8ff) } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute vec4 lens;
      varying vec4 shape;
      varying vec2 offset;
      varying float facing;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * mv;
        offset = uv;
        shape = lens;
        vec3 axis = normalize(normalMatrix * vec3(0.,0.,lens.z));
        float angle = dot(axis, isOrthographic ? vec3(0.,0.,1.) : normalize(-mv.xyz));
        facing = smoothstep(.01,.5,angle) * (1.-smoothstep(65.,145.,-mv.z));
      }`,
    fragmentShader: `
      uniform float braking;
      uniform vec3 white;
      varying vec4 shape;
      varying vec2 offset;
      varying float facing;
      void main(){
        vec2 q = abs(offset);
        float dist = shape.w>.5 ? abs(length(q)-shape.x*.77)-shape.x*.205 :
          length(max(q-shape.xy+.012,0.))-.012;
        float aa = max(fwidth(dist),.002);
        float led = 1.-smoothstep(-aa*.5,aa*.5,dist);
        float halo = max(0., 1.-length(q*vec2(1.9,2.1)));
        float bloom = halo*halo*halo;
        float streak = max(0.,1.-q.x*1.95)*exp(-q.y*90.);
        vec3 rgb = shape.z<0. ? white*(led*1.55+bloom*.34+streak*.32)
          : vec3(1.,.049,.011)*(led*(.84+braking*.64)+bloom*(.18+braking*.46)+streak*.09);
        gl_FragColor = vec4(rgb*facing,1.);
      }`,
  });
  material.forceSinglePass = true;
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 4;
  mesh.name = "lens-glow";
  mesh.userData.ownCarGeometry = true;
  return mesh;
}
