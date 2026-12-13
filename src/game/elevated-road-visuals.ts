import { deck } from "./deck";
import * as THREE from "three";
import type { RoadPath } from "./map-layouts";

export function buildElevatedRoads(roads: readonly RoadPath[], surface: THREE.Material, textureSize: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "elevated-roads";
  const deckPositions: number[] = [];
  const wallPositions: number[] = [];
  const stripePositions = new Map<number, number[]>();
  type Vertex = readonly [number, number, number];
  const quad = (vertices: number[], a: Vertex, b: Vertex, c: Vertex, d: Vertex) => {
    vertices.push(...a, ...b, ...c, ...c, ...d, ...a);
  };
  for (const road of roads) {
    const { points, width, elevations, openSpans, edgeStripeColor = 0xd7d8ca } = road;
    if (!elevations?.some(y => y > 0)) continue;
    const stripes = stripePositions.get(edgeStripeColor) ?? [];
    stripePositions.set(edgeStripeColor, stripes);
    const { sections } = deck(road);
    const vertex = (i: number, offset: number, elevation = elevations[i] + 0.022): Vertex => {
      const [left, center, right] = sections[i];
      return [center.x + (right.x-left.x)*offset/width, elevation, center.z + (right.z-left.z)*offset/width];
    };
    for (let i = 0; i + 1 < points.length; i++) {
      if (elevations[i] === 0 && elevations[i + 1] === 0) continue;
      const left = -width / 2, right = width / 2;
      quad(deckPositions, vertex(i, left), vertex(i + 1, left), vertex(i + 1, 0), vertex(i, 0));
      quad(deckPositions, vertex(i, 0), vertex(i + 1, 0), vertex(i + 1, right), vertex(i, right));
      for (const side of [left, right]) {
        const open = openSpans?.includes(i);
        const underside = open ? 0.7 : Infinity;
        quad(wallPositions, vertex(i, side, Math.max(-0.02, elevations[i] - underside)),
          vertex(i + 1, side, Math.max(-0.02, elevations[i + 1] - underside)), vertex(i + 1, side), vertex(i, side));
        const stripe = side - Math.sign(side) * 0.42;
        quad(stripes, vertex(i, stripe - 0.09, elevations[i] + 0.044), vertex(i + 1, stripe - 0.09, elevations[i + 1] + 0.044),
          vertex(i + 1, stripe + 0.09, elevations[i + 1] + 0.044), vertex(i, stripe + 0.09, elevations[i] + 0.044));
      }
    }
  }
  if (!deckPositions.length) return group;
  const mesh = (name: string, positions: number[], material: THREE.Material, textured = false) => {
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    if (textured) {
      const uv = [];
      for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / textureSize + 0.5, 0.5 - positions[i + 2] / textureSize);
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    }
    geometry.computeVertexNormals();
    const result = new THREE.Mesh(geometry, material);
    result.name = name;
    result.receiveShadow = true;
    return result;
  };
  const top = surface.clone();
  top.onBeforeCompile = surface.onBeforeCompile;
  top.customProgramCacheKey = surface.customProgramCacheKey;
  top.side = THREE.DoubleSide;
  group.add(
    mesh("road-retaining-walls", wallPositions, new THREE.MeshStandardMaterial({ color: 0x777e79, side: THREE.DoubleSide })),
    mesh("road-decks", deckPositions, top, true),
    ...[...stripePositions.entries()].map(([color, positions]) => mesh("road-shoulder-lines", positions,
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }))),
  );
  return group;
}
