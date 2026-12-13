import * as THREE from "three";

export interface Dent {
  x: number;
  z: number;
  depth: number;
}

export function contactDent(angle: number, x: number, z: number, width: number, length: number, damage: number): Dent {
  const localX = z * Math.sin(angle) - x * Math.cos(angle);
  const localZ = -x * Math.sin(angle) - z * Math.cos(angle);
  const scale = Math.max(Math.abs(localX) / width, Math.abs(localZ) / length);
  return { x: scale ? localX / scale : 0, z: scale ? localZ / scale : -length, depth: Math.min(0.33, damage * 0.013) };
}

// Convert quantized GLB coordinates into metres before denting. Never modify a shared attribute.
export function dentPanels(root: THREE.Object3D, dent: Dent) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  const push = new THREE.Vector3(-dent.x, 0, -dent.z).normalize();
  const radius = 0.72 + dent.depth * 2;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node.name.includes("glow") || node.name.includes("shadow")) return;
    for (let p: THREE.Object3D | null = node; p && p !== root; p = p.parent) {
      if (/wheel|hub_center|rim and tire/i.test(p.name)) return;
    }
    const toCar = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    const local = toCar.clone().invert();
    const geometry: THREE.BufferGeometry = node.geometry;
    const source = geometry.getAttribute("position");
    let changed: THREE.BufferAttribute | undefined;
    for (let i = 0; i < source.count; i++) {
      point.fromBufferAttribute(source, i).applyMatrix4(toCar);
      const distance = Math.hypot(point.x - dent.x, (point.y - 0.59) * 1.25, point.z - dent.z);
      if (distance >= radius || point.y < 0.14) continue;
      if (!changed) {
        changed = new THREE.Float32BufferAttribute(new Float32Array(source.count * 3), 3);
        for (let j = 0; j < source.count; j++) changed.setXYZ(j, source.getX(j), source.getY(j), source.getZ(j));
      }
      const amount = (1 - THREE.MathUtils.smoothstep(distance, 0, radius)) * dent.depth;
      const crease = Math.sin(point.x * 16 + point.z * 11 + point.y * 23);
      point.y += amount * (0.23 + 0.18 * crease);
      point.addScaledVector(push, amount * (1 + 0.18 * crease)).applyMatrix4(local);
      changed.setXYZ(i, point.x, point.y, point.z);
    }
    if (!changed) return;
    if (!node.userData.dented) {
      node.userData.originalGeometry = geometry;
      node.geometry = geometry.clone();
      node.userData.dented = true;
    } else {
      node.geometry.dispose();
    }
    node.geometry.setAttribute("position", changed);
    node.geometry.deleteAttribute("normal");
    node.geometry.computeVertexNormals();
    node.geometry.computeBoundingSphere();
    node.geometry.computeBoundingBox();
  });
}
