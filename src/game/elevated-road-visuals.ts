import { abutments, deck } from "./deck";
import * as THREE from "three";
import type { RoadPath } from "./map-layouts";

function bridgeConcrete() {
  const material = new THREE.MeshStandardMaterial({ color: 0x9a9488, side: THREE.DoubleSide, roughness: 0.88 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 pier;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      pier=position;
    `,
      );
    shader.fragmentShader =
      "varying vec3 pier;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec3 n=normalize(abs(cross(dFdx(pier),dFdy(pier)))+1.e-7);
      float soffit=step(.8,n.y);
      vec2 uv=vec2(n.x>n.z?pier.z:pier.x,pier.y);
      if(soffit>.5)uv=pier.xz;
      vec2 slab=uv/vec2(3.2,1.4);
      vec2 edge=abs(fract(slab+.5)-.5);
      vec2 fw=max(fwidth(slab),vec2(.002));
      vec2 seam=smoothstep(vec2(.003),fw+.008,edge);
      float noise=fract(sin(dot(floor(uv*16.),vec2(41.8,62.7)))*4273.3);
      float stain=fract(sin(dot(floor(slab),vec2(41.8,62.7)))*4273.3);
      diffuseColor.rgb*= (.79+.23*stain+.11*noise)*(.65+.35*min(seam.x,seam.y));
      diffuseColor.rgb*= .46+.54*smoothstep(.03,1.15,pier.y);
      if(soffit<.5 && abs(pier.y-.77)<.08)diffuseColor.rgb=vec3(.69,.31,.043);
      if(soffit>.5) {
        float rib=abs(fract(uv.y*.27)-.5);
        diffuseColor.rgb*= .67+.33*smoothstep(.02,.06,rib);
        float led=(1.-smoothstep(.012,.036,abs(fract(uv.x*.18)-.5)))*(1.-smoothstep(.16,.18,rib));
        totalEmissiveRadiance+=vec3(1.,.72,.38)*led*3.;
      }
    `,
      );
  };
  return material;
}

export function buildElevatedRoads(
  roads: readonly RoadPath[],
  surface: THREE.Material,
  textureSize: number,
): THREE.Group {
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
    const { width, openSpans, edgeStripeColor } = road;
    if (!road.elevations?.some((y) => y > 0)) continue;
    const stripes = edgeStripeColor === undefined ? undefined : (stripePositions.get(edgeStripeColor) ?? []);
    if (stripes && edgeStripeColor !== undefined) stripePositions.set(edgeStripeColor, stripes);
    const { sections, spans } = deck(road);
    const elevations = sections.map((row) => row[1].y);
    const vertex = (i: number, offset: number, elevation = elevations[i] + 0.022): Vertex => {
      const [left, center, right] = sections[i];
      return [
        center.x + ((right.x - left.x) * offset) / width,
        elevation,
        center.z + ((right.z - left.z) * offset) / width,
      ];
    };
    for (const i of abutments(road)) {
      const y = elevations[i] - 0.7;
      if (y > 0)
        quad(
          wallPositions,
          vertex(i, -width / 2, -0.02),
          vertex(i, width / 2, -0.02),
          vertex(i, width / 2, y),
          vertex(i, -width / 2, y),
        );
    }
    for (const end of [0, sections.length - 1]) {
      if (end === 0 ? road.joints?.start : road.joints?.end) continue;
      const y = elevations[end];
      if (y <= 0) continue;
      const bottom = openSpans?.includes(spans[end === 0 ? 0 : end - 1]) ? Math.max(-0.02, y - 0.7) : -0.02;
      quad(
        wallPositions,
        vertex(end, -width / 2, bottom),
        vertex(end, width / 2, bottom),
        vertex(end, width / 2),
        vertex(end, -width / 2),
      );
    }
    for (let i = 0; i + 1 < sections.length; i++) {
      if (elevations[i] === 0 && elevations[i + 1] === 0) continue;
      const left = -width / 2,
        right = width / 2;
      quad(deckPositions, vertex(i, left), vertex(i + 1, left), vertex(i + 1, 0), vertex(i, 0));
      quad(deckPositions, vertex(i, 0), vertex(i + 1, 0), vertex(i + 1, right), vertex(i, right));
      const open = openSpans?.includes(spans[i]);
      if (open) {
        // Close the soffit so the tunnel sees concrete instead of upside-down lane markings.
        const lower = (j: number, w: number) => vertex(j, w, Math.max(-0.02, elevations[j] - 0.7));
        for (const half of [left, 0])
          quad(wallPositions, lower(i, half), lower(i + 1, half), lower(i + 1, half + right), lower(i, half + right));
      }
      for (const side of [left, right]) {
        const underside = open ? 0.7 : Infinity;
        quad(
          wallPositions,
          vertex(i, side, Math.max(-0.02, elevations[i] - underside)),
          vertex(i + 1, side, Math.max(-0.02, elevations[i + 1] - underside)),
          vertex(i + 1, side),
          vertex(i, side),
        );
        if (!stripes) continue;
        const stripe = side - Math.sign(side) * 0.42;
        quad(
          stripes,
          vertex(i, stripe - 0.09, elevations[i] + 0.044),
          vertex(i + 1, stripe - 0.09, elevations[i + 1] + 0.044),
          vertex(i + 1, stripe + 0.09, elevations[i + 1] + 0.044),
          vertex(i, stripe + 0.09, elevations[i] + 0.044),
        );
      }
    }
  }
  if (!deckPositions.length) return group;
  const mesh = (name: string, positions: number[], material: THREE.Material, textured = false) => {
    const geometry = new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    if (textured) {
      const uv = [];
      for (let i = 0; i < positions.length; i += 3)
        uv.push(positions[i] / textureSize + 0.5, 0.5 - positions[i + 2] / textureSize);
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
    mesh("road-retaining-walls", wallPositions, bridgeConcrete()),
    mesh("road-decks", deckPositions, top, true),
    ...[...stripePositions.entries()].map(([color, positions]) =>
      mesh("road-shoulder-lines", positions, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })),
    ),
  );
  return group;
}
