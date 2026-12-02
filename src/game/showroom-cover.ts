import * as THREE from "three";
import type { CarSpec } from "./types";

interface CoverShape {
  width: number;
  length: number;
  hood: number;
  deck: number;
  roof: number;
  // Along the car from nose to tail: windscreen foot, roof start, roof end, rear glass foot.
  cabin: [number, number, number, number];
}

const bodyShapes = {
  hatch: { width: 1.65, length: 4.20, hood: .72, deck: .79, roof: 1.36, cabin: [.27, .47, .73, .98] },
  coupe: { width: 1.76, length: 4.40, hood: .73, deck: .79, roof: 1.29, cabin: [.32, .53, .67, .92] },
  low: { width: 1.80, length: 4.36, hood: .59, deck: .75, roof: 1.18, cabin: [.31, .49, .63, .90] },
  sedan: { width: 1.76, length: 4.46, hood: .79, deck: .83, roof: 1.41, cabin: [.24, .45, .68, .84] },
} satisfies Record<NonNullable<CarSpec["body"]>, CoverShape>;

// Approximate proportions for the drape. No car model or trim is needed underneath it.
const carShapes = new Map<string, CoverShape>([
  ["supra", { width: 1.82, length: 4.52, hood: .72, deck: .85, roof: 1.29, cabin: [.34, .55, .66, .95] }],
  ["supra-a90", { width: 1.85, length: 4.382, hood: .74, deck: .84, roof: 1.29, cabin: [.42, .57, .68, .90] }],
  ["silvia", { width: 1.73, length: 4.45, hood: .71, deck: .79, roof: 1.29, cabin: [.29, .49, .66, .86] }],
  ["rx7", { width: 1.78, length: 4.30, hood: .62, deck: .75, roof: 1.24, cabin: [.34, .53, .63, .94] }],
  ["r34", { width: 1.84, length: 4.61, hood: .79, deck: .89, roof: 1.39, cabin: [.27, .47, .68, .82] }],
  ["nsx", { width: 1.84, length: 4.43, hood: .55, deck: .77, roof: 1.17, cabin: [.23, .42, .53, .89] }],
  ["evo", { width: 1.80, length: 4.52, hood: .85, deck: .90, roof: 1.46, cabin: [.22, .43, .69, .85] }],
  ["subaru", { width: 1.795, length: 4.595, hood: .81, deck: .91, roof: 1.475, cabin: [.28, .44, .68, .84] }],
  ["vaz2107turbo", { width: 1.64, length: 4.20, hood: .78, deck: .83, roof: 1.43, cabin: [.30, .44, .68, .82] }],
]);

const around = 160;
const across = 32;
const down = 24;
const { lerp, smoothstep } = THREE.MathUtils;

function surfaceHeight(shape: CoverShape, x: number, along: number): number {
  const [windshield, roofFront, roofBack, rearGlass] = shape.cabin;
  const cabin = smoothstep(along, windshield, roofFront) * (1 - smoothstep(along, roofBack, rearGlass));
  const shoulder = Math.abs(x);
  const canopy = cabin * (1 - smoothstep(shoulder, .46, .96));
  const belt = lerp(shape.hood, shape.deck, smoothstep(along, .26, .85));
  const bumper = .09 * (1 - smoothstep(along, 0, .13)) + .065 * smoothstep(along, .9, 1);
  return lerp(belt, shape.roof, canopy)
    - .07 * shoulder ** 2 - .05 * smoothstep(shoulder, .70, 1) - bumper;
}

export function buildShowroomCover(spec: Pick<CarSpec, "id" | "body">): THREE.Group {
  const shape = carShapes.get(spec.id) ?? bodyShapes[spec.body ?? "coupe"];
  const halfWidth = shape.width / 2;
  const halfLength = shape.length / 2;
  const phase = (spec.id.length % 7) * .63;
  const positions = [0, surfaceHeight(shape, 0, .5), 0];
  const colors = [1, 1, 1];
  const indices: number[] = [];
  const perimeter = Array.from({ length: around + 1 }, (_, column) => {
    const angle = column / around * Math.PI * 2;
    const side = Math.sin(angle), end = -Math.cos(angle);
    // A rounded rectangular footprint keeps the fabric broad across the bumpers.
    const span = (side ** 8 + end ** 8) ** (-1 / 8);
    return { side, end, x: side * span, z: end * span, distance: 0 };
  });
  for (let column = 1; column <= around; column++) {
    const point = perimeter[column];
    const last = perimeter[column - 1];
    point.distance = last.distance + Math.hypot((point.x - last.x) * halfWidth, (point.z - last.z) * halfLength);
  }
  const length = perimeter[around].distance;

  for (let column = 0; column < around; column++) {
    const next = (column + 1) % around;
    indices.push(0, next + 1, column + 1);
  }

  for (let row = 1; row <= across + down; row++) {
    const span = Math.min(row / across, 1);
    const fall = Math.max(0, (row - across) / down);
    // The hem extends beyond the body. Roll the cloth into the skirt at the shoulders.
    const roll = .95 + .05 * Math.sin(Math.PI / 2 * Math.min(fall / .16, 1));
    for (let column = 0; column < around; column++) {
      const { side, end, distance, x: edgeX, z: edgeZ } = perimeter[column];
      const x = edgeX * span;
      const z = edgeZ * span;
      const along = (z + 1) / 2;

      // Folds widen and drift toward the ground as the cloth loses the support of the car.
      const angle = distance / length * Math.PI * 2;
      const foldAngle = angle + fall * (.066 * Math.sin(4 * angle + phase) + .043 * Math.sin(7 * angle));
      const fold = Math.sin(19 * foldAngle + .95 * Math.sin(5 * foldAngle) + phase)
        + .29 * Math.sin(27 * foldAngle + phase * .8);
      const gathered = (.01 + .046 * smoothstep(fall, 0, .77)) * smoothstep(span, .68, 1);
      const hem = .034 + .013 * Math.sin(9 * angle + phase) + .009 * Math.sin(17 * angle + .46);
      const flare = .059 * fall - .034 * Math.sin(Math.PI * fall)
        + .026 * fall * Math.sin(5 * angle + phase);
      const outward = flare + gathered * fold;
      const height = surfaceHeight(shape, x, along) + .014 * fold * smoothstep(span, .46, 1);
      const y = lerp(height, hem, fall ** 1.14);
      positions.push(x * halfWidth * roll + side * outward, y, z * halfLength * roll + end * outward);

      const edge = smoothstep(fall, .89, .97) * (1 - smoothstep(fall, .97, 1));
      const shade = .98 + .019 * fold * smoothstep(span, .27, 1) - .17 * edge;
      colors.push(shade, shade, shade);
    }
    if (row === 1) continue;

    const start = 1 + (row - 1) * around;
    for (let column = 0; column < around; column++) {
      const here = start + column;
      const next = start + (column + 1) % around;
      indices.push(here - around, next - around, here, next - around, next, here);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new THREE.MeshPhysicalMaterial({
    color: 0x343b48,
    roughness: .82,
    sheen: .65,
    sheenColor: 0x7d899e,
    sheenRoughness: .76,
    vertexColors: true,
  });
  const cloth = new THREE.Mesh(geometry, material);
  cloth.castShadow = true;
  const cover = new THREE.Group();
  cover.add(cloth);
  return cover;
}
