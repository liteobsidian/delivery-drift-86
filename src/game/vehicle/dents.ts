import * as THREE from "three";
import type { BodyState } from "../profile/model";
import { bumperRig } from "./bumpers";
import { fitGlass, type GlassMotion } from "./lens-glass";
import { clearShatteredLenses, deformOptics, writeStreetBeams, type LensBreak } from "./optics";

export interface Dent {
  x: number;
  z: number;
  depth: number;
  halfLength?: number;
  offsetX?: number;
  offsetZ?: number;
}

// Saves have condition and part loss, but no contact directions. Show shallow
// wear without inventing a failed lamp unless the nose is missing or wrecked.
export function storedDamage(state: BodyState) {
  if (state.wrecked || state.hp <= 0) return 28;
  if (state.bumperLost) return 19;
  return state.hp < 92 ? Math.min(7, (100 - state.hp) * 0.24) : 0;
}

/** Project the world-space direction towards the obstacle onto the local footprint. */
export function contactDent(
  angle: number, x: number, z: number, width: number, length: number, damage: number,
  offsetX = 0, offsetZ = 0,
): Dent {
  const localX = z * Math.sin(angle) - x * Math.cos(angle);
  const localZ = -x * Math.sin(angle) - z * Math.cos(angle);
  const scale = Math.max(Math.abs(localX) / width, Math.abs(localZ) / length);
  // An oblique wall reaches the leading corner before the centre of the door.
  const oblique = scale ? THREE.MathUtils.smoothstep(Math.abs(localZ) / Math.hypot(x, z), 0.3, 0.85) : 0;
  return {
    x: offsetX + (scale ? localX / scale : 0),
    z: offsetZ + (scale ? THREE.MathUtils.lerp(localZ / scale, Math.sign(localZ) * length, oblique) : -length),
    depth: Math.min(0.36, damage * 0.016), halfLength: length,
    offsetX, offsetZ,
  };
}

// Traffic also uses this pair of fields to return a pooled car to its pristine geometry.
function privateGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  if (!mesh.userData.dented) {
    mesh.userData.originalGeometry = mesh.geometry;
    mesh.geometry = mesh.geometry.clone();
    mesh.userData.dented = true;
  }
  return mesh.geometry;
}

function floatPositions(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  if (position instanceof THREE.BufferAttribute && position.array instanceof Float32Array) return position;
  // Meshopt may pack signed, normalized coordinates in interleaved integer attributes.
  const converted = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) converted.setXYZ(i, position.getX(i), position.getY(i), position.getZ(i));
  geometry.setAttribute("position", converted);
  return converted;
}

export function dentPanels(root: THREE.Object3D, dent: Dent, animate = false, onBreak?: LensBreak, replay = false) {
  if (!(dent.depth > 0)) return;
  const bumpers = bumperRig(root);
  // Keep the permanent crush in the assembly frame, independent of spring motion.
  bumpers?.neutral();
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3(), rest = new THREE.Vector3();
  const push = new THREE.Vector3((dent.offsetX ?? 0) - dent.x, 0, (dent.offsetZ ?? 0) - dent.z).normalize();
  const radius = 0.91 + dent.depth * 1.55;
  const impact = new THREE.Sphere(new THREE.Vector3(dent.x, 0.59, dent.z), radius);
  const box = new THREE.Box3();
  const normal = new THREE.Vector3(), tangent = new THREE.Vector3(), bitangent = new THREE.Vector3();
  const before = new THREE.Vector3(), sample = new THREE.Vector3(), sampleRest = new THREE.Vector3();

  // Sample one continuous field in assembly metres across seams, trim and lamp mounts.
  // Rest coordinates keep repeated hits on the same panel and limit crush travel.
  function deform(p: THREE.Vector3, start: THREE.Vector3, bumper = false) {
    const dx = start.x - dent.x, dz = start.z - dent.z, dy = start.y - 0.59;
    const d2 = dx * dx + dz * dz + dy * dy * 1.56;
    if (d2 >= radius * radius || start.y <= (bumper ? 0.02 : 0.11)) return false;
    const side = ((dent.offsetX ?? 0) - start.x) * push.x + ((dent.offsetZ ?? 0) - start.z) * push.z;
    if (side <= 0) return false;
    const travel = Math.max(0, 1 - p.distanceTo(start) / 0.53);
    const falloff = 1 - THREE.MathUtils.smoothstep(Math.sqrt(d2), 0, radius);
    // The thin lower lip moves with its bumper. Pinning it to the chassis
    // floor stretches the fascia into a shelf when the upper band caves in.
    const height = bumper ? THREE.MathUtils.smoothstep(start.y, 0.02, 0.11) : THREE.MathUtils.smoothstep(start.y, 0.11, 0.24);
    // A front/rear crumple zone bottoms out at the wheelhouse. Keep the
    // rolled lip around the tyre rather than driving it through the rubber.
    const sideReach = Math.abs(start.x - (dent.offsetX ?? 0));
    const axle = Math.abs(start.z - (dent.offsetZ ?? 0)) - (dent.halfLength ?? 2.1) * .565;
    const arch = THREE.MathUtils.smoothstep(sideReach, .47, .77)
      * (1 - THREE.MathUtils.smoothstep(axle * axle + (start.y - .335) ** 2, .14, .49));
    const amount = dent.depth * falloff * travel * height * (1 - arch * .95)
      * THREE.MathUtils.smoothstep(side, 0, 0.5);
    const fold = Math.sin((dx * push.z - dz * push.x) * 13 + dy * 17);
    p.addScaledVector(push, amount * (1 + .044 * fold));
    p.y += amount * (.09 + .078 * fold + .24 * dy);
    return amount > 0;
  }

  // Deform the mounts first, independent of GLB traversal order.
  const optics = root.getObjectByName("lens-glow");
  let glass: GlassMotion[] = [];
  if (optics instanceof THREE.Mesh && optics.geometry.userData.mounts) {
    privateGeometry(optics);
    glass = deformOptics(optics, deform, onBreak);
    const road = optics.parent?.getObjectByName("traffic-shadow");
    if (road instanceof THREE.Mesh) writeStreetBeams(privateGeometry(road), optics);
  }

  // Bend a short tangent in the same field. This retains authored smoothing,
  // split normals and untouched panels, even for an entire car in one mesh.
  function bend(axis: THREE.Vector3, bumper: boolean) {
    deform(sample.copy(before).add(axis), sampleRest.copy(rest).add(axis), bumper);
    if (!bumper && glass.length) fitGlass(sample, sampleRest, glass);
    axis.subVectors(sample, point);
  }

  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    if (node.name.startsWith("shattered-lens-")) return;
    if (node.name.includes("glow") || node.name.includes("shadow")) return;
    let bumper = false;
    for (let p: THREE.Object3D | null = node; p && p !== root; p = p.parent) {
      if (/wheel|hub_center|rim and tire/i.test(p.name)) return;
      if (p.userData.bumperMount) bumper = true;
    }
    const toCar = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    const original: THREE.BufferGeometry = node.userData.originalGeometry ?? node.geometry;
    if (original.boundingBox && !box.copy(original.boundingBox).applyMatrix4(toCar).intersectsSphere(impact)) return;
    const source = original.getAttribute("position");
    if (!source) return;
    const local = toCar.clone().invert();
    const toCarNormal = new THREE.Matrix3().getNormalMatrix(toCar);
    const toMeshNormal = new THREE.Matrix3().getNormalMatrix(local);
    const current = node.geometry.getAttribute("position");
    let changed: THREE.BufferAttribute | undefined;
    let normals: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    for (let i = 0; i < source.count; i++) {
      rest.fromBufferAttribute(source, i).applyMatrix4(toCar);
      if (current === source) before.copy(rest);
      else before.fromBufferAttribute(current, i).applyMatrix4(toCar);
      if (!deform(point.copy(before), rest, bumper)) continue;
      if (!bumper && glass.length) fitGlass(point, rest, glass);
      if (!changed) {
        const geometry = privateGeometry(node);
        changed = floatPositions(geometry);
        normals = geometry.getAttribute("normal");
      }
      if (normals) {
        normal.fromBufferAttribute(normals, i).applyNormalMatrix(toCarNormal);
        if (Math.abs(normal.y) > 0.9) tangent.set(normal.y, -normal.x, 0);
        else tangent.set(-normal.z, 0, normal.x);
        tangent.setLength(0.01);
        bitangent.crossVectors(normal, tangent);
        bend(tangent, bumper);
        bend(bitangent, bumper);
        normal.crossVectors(tangent, bitangent).applyNormalMatrix(toMeshNormal);
        normals.setXYZ(i, normal.x, normal.y, normal.z);
      }
      point.applyMatrix4(local);
      changed.setXYZ(i, point.x, point.y, point.z);
    }
    if (!changed) return;
    changed.needsUpdate = true;
    if (normals) normals.needsUpdate = true;
    else node.geometry.computeVertexNormals();
    node.geometry.computeBoundingBox();
    node.geometry.boundingSphere = node.geometry.boundingBox.getBoundingSphere(node.geometry.boundingSphere ?? new THREE.Sphere());
  });
  if (!replay) bumpers?.hit(dent, (p, rest) => deform(p, rest, true), animate);
}

// Used by pooled NPC slots and when seeking behind a crash in the replay.
export function resetPanels(root: THREE.Group) {
  root.traverse(node => {
    if (node instanceof THREE.Mesh && node.userData.dented) {
      if (node.name === "lens-glow") clearShatteredLenses(node);
      node.geometry.dispose();
      node.geometry = node.userData.originalGeometry;
      delete node.userData.originalGeometry;
      delete node.userData.dented;
    }
  });
}
