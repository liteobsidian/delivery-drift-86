import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AFTERMARKET_RIMS } from "./vehicle-customization";

const CORNERS = ["FL", "FR", "RL", "RR"] as const;
const LADA_RIM_MATERIALS = new Set(["rim barrel", "satin bronze"]);
const LADA_BRAKE_MATERIALS = new Set(["brake steel"]);
const CENTER_FACE = { "bbs-rs": .265, te37: .350, "meister-s1": .450 } as const;
type RimId = typeof AFTERMARKET_RIMS[number]["id"];
type RimPart = { geometry: THREE.BufferGeometry; color: number; metalness: number; roughness: number };
type RimEnvelope = { partDepth: number; face: number; radial: number };
type Section = readonly [radius: number, offset: number, width: number, front: number, back: number];
const designCache = new Map<RimId, RimPart[]>();

function lip(profile: readonly (readonly [number, number])[]): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), 40).rotateZ(-Math.PI / 2);
}

function button(radius: number, depth: number, x: number, y = 0, z = 0, sides = 8): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(radius, radius, depth, sides)
    .rotateZ(-Math.PI / 2).translate(x, y, z);
}

/** Angular spoke profiles in the hub's normalized X-axis reference frame. */
function arm(theta: number, sections: readonly Section[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [radius, offset, width, front, back] of sections) {
    const halfAngle = Math.asin(width / radius);
    for (const x of [front, back]) {
      for (const side of [-1, 1]) {
        const angle = theta + offset + halfAngle * side;
        pos.push(x, Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
    }
  }
  const faces = [0, 1, 3, 0, 3, 2];
  const quad = (a: number, b: number, c: number, d: number) => faces.push(a, b, c, a, c, d);
  for (let i = 0; i < (sections.length - 1) * 4; i += 4) {
    quad(i, i + 4, i + 5, i + 1);
    quad(i + 2, i + 3, i + 7, i + 6);
    quad(i, i + 2, i + 6, i + 4);
    quad(i + 1, i + 5, i + 7, i + 3);
  }
  const end = (sections.length - 1) * 4;
  quad(end, end + 2, end + 3, end + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

function finish(color: number, metalness: number, roughness: number, ...parts: THREE.BufferGeometry[]): RimPart {
  for (const part of parts) part.deleteAttribute("uv");
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return { geometry, color, metalness, roughness };
}

function around(count: number, draw: (angle: number) => THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  return Array.from({ length: count }, (_, i) => draw((i / count) * Math.PI * 2)).flat();
}

function hubHardware(count: number, radial: number, face: number, size: number): THREE.BufferGeometry[] {
  return around(count, angle => [button(size, .065, face, Math.cos(angle) * radial, Math.sin(angle) * radial, 6)]);
}

function design(id: RimId): RimPart[] {
  const previous = designCache.get(id);
  if (previous) return previous;
  let parts: RimPart[];
  if (id === "bbs-rs") {
    const basket = around(16, angle => [-1, 1].map(turn => arm(angle, [
      [.245, -.100 * turn, .021, -.265, -.420],
      [.485, .040 * turn, .020, -.245, -.390],
      [.721, .200 * turn, .021, -.230, -.340],
      [.890, .300 * turn, .024, -.218, -.330],
    ])));
    parts = [
      finish(0xd0d5d9, .59, .25, lip([[.89,-1],[.98,-1],[1,-.05],[.988,0],[.943,0],[.898,-.200],[.875,-.30],[.878,-.75],[.89,-1]])),
      finish(0xc29d53, .47, .30, button(.269,.16,-.338), ...basket),
      finish(0x9ca5af, .45, .29, ...hubHardware(24,.932,-.082,.021), button(.164,.16,-.155,0,0,6)),
      finish(0x1c242c, .35, .29, button(.102,.039,-.062,0,0,24)),
    ];
  } else if (id === "te37") {
    const spokes = around(6, angle => [arm(angle, [
      [.261, 0, .116, -.350, -.555], [.419, 0, .109, -.292, -.485],
      [.700, -.012, .094, -.121, -.280], [.909, -.016, .114, -.095, -.245],
    ])]);
    parts = [
      finish(0xa1734b, .45, .32,
        lip([[.88,-1],[.99,-1],[1,-.07],[.987,0],[.939,0],[.888,-.128],[.862,-.295],[.872,-.75],[.88,-1]])),
      finish(0xa1734b, .45, .32, button(.303,.17,-.380), ...spokes),
      finish(0x3c3934, .31, .37, button(.155,.08,-.278,0,0,20)),
      finish(0xc8c0b8, .57, .32, ...hubHardware(5,.214,-.262,.036)),
    ];
  } else {
    const blades = around(5, angle => [arm(angle, [
      [.270, 0, .129, -.450, -.610], [.420, 0, .128, -.417, -.567],
      [.644, 0, .138, -.350, -.508], [.829, 0, .162, -.320, -.450],
    ])]);
    parts = [
      finish(0xd6e0e6, .61, .23,
        lip([[.88,-1],[.98,-1],[1,-.055],[.988,0],[.949,0],[.922,-.132],[.889,-.220],[.829,-.309],[.810,-.462],[.83,-.75],[.88,-1]])),
      finish(0x646e81, .31, .36, button(.304,.21,-.439), ...blades),
      finish(0x919ca5, .47, .32, ...hubHardware(19,.870,-.250,.025),
        ...hubHardware(5,.207,-.312,.037), button(.130,.061,-.293,0,0,20)),
    ];
  }
  designCache.set(id, parts);
  return parts;
}

function wheelEnvelope(hub: THREE.Object3D, references: THREE.Object3D[], side: number): RimEnvelope | undefined {
  let inner = Infinity, face = -Infinity, radial = 0;
  const inverse = hub.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  const transform = new THREE.Matrix4();
  for (const reference of references) reference.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.getAttribute("position");
    if (!positions) return;
    transform.multiplyMatrices(inverse, mesh.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(transform);
      inner = Math.min(inner, side * point.x);
      face = Math.max(face, side * point.x);
      radial = Math.max(radial, Math.hypot(point.y, point.z));
    }
  });
  return radial > 0 && face > inner ? { partDepth: face - inner, face, radial } : undefined;
}

function rimId(value: string): value is RimId {
  return AFTERMARKET_RIMS.some(option => option.id === value);
}

function hasMaterials(object: THREE.Object3D, names: ReadonlySet<string>): boolean {
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials.length > 0 && materials.every(material => names.has(material.name.toLowerCase()));
}

function disposeRim(group: THREE.Group): void {
  for (const part of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
    part.geometry.dispose();
    part.material.dispose();
  }
  group.removeFromParent();
}

/** Uses the factory envelope so switching rims cannot widen the wheel footprint. */
export function prepareRimAppearance(root: THREE.Object3D): (id: string) => void {
  const slots = CORNERS.flatMap(corner => {
    const hub = root.getObjectByName("hub_center_" + corner);
    if (!hub) return [];
    const stock = hub.getObjectByName("rim_factory_" + corner);
    const variants = hub.children.filter(node => node.name.startsWith("rim_") && node.name.endsWith("_" + corner));
    const baseParts = hub.children.filter(node => ["wheel_barrel_", "hub_cap_"].some(prefix => node.name === prefix + corner));
    const brakes = hub.children.filter(node => /^brake_(rotor|disc)_/.test(node.name));
    if (!stock) hub.traverse(node => {
      if (hasMaterials(node, LADA_RIM_MATERIALS)) baseParts.push(node);
      if (hasMaterials(node, LADA_BRAKE_MATERIALS)) brakes.push(node);
    });
    const side = corner.endsWith("L") ? -1 : 1;
    const references = stock ? [stock, ...baseParts] : baseParts;
    return [{ corner, hub, variants, baseParts, references, brakes, side }];

  });

  let applied: string | undefined;
  let generated: THREE.Group[] = [];
  let fits: (RimEnvelope & { clearance: number } | undefined)[] | undefined;
  return requested => {
    if (rimId(requested) && !fits) {
      root.updateMatrixWorld(true);
      fits = slots.map(({ hub, references, brakes, side }) => {
        const fit = wheelEnvelope(hub, references, side);
        if (!fit) return undefined;
        const brake = wheelEnvelope(hub, brakes, side);
        const clearance = brake ? Math.max(.02, (fit.face - brake.face - .003) / fit.partDepth) : 1;
        return { ...fit, clearance };
      });
    }
    const aftermarket = rimId(requested) && slots.length === 4 && fits?.every(Boolean);
    const id = aftermarket || slots.some(slot => slot.variants.some(node => node.name === `rim_${requested}_${slot.corner}`))
      ? requested : "factory";
    if (applied === id) return;
    applied = id;
    for (const group of generated) disposeRim(group);
    generated = [];
    for (const [index, { corner, hub, side, variants, baseParts }] of slots.entries()) {
      const fit = fits?.[index];
      for (const variant of variants) variant.visible = variant.name === `rim_${id}_${corner}`;
      for (const part of baseParts) part.visible = !aftermarket;
      if (!aftermarket || !fit || !rimId(id)) continue;
      const group = new THREE.Group();
      group.name = `rim_${id}_${corner}`;
      group.position.x = side * fit.face;
      group.rotation.y = side < 0 ? Math.PI : 0;
      group.scale.set(fit.partDepth, fit.radial, fit.radial);
      const centerDepth = Math.min(1, fit.clearance / CENTER_FACE[id]);
      for (const [layer, { geometry, color, metalness, roughness }] of design(id).entries()) {
        const part = new THREE.Mesh(geometry.clone(), new THREE.MeshStandardMaterial({ color, metalness, roughness }));
        // Keep the decorative face clear of large rotors without moving the lip.
        if (layer > 0) part.scale.x = centerDepth;
        part.userData.ownCarGeometry = true;
        group.add(part);
      }
      hub.add(group);
      generated.push(group);
    }
  };
}
