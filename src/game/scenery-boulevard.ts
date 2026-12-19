import * as THREE from "three";
import type { SceneryPlacement } from "./scenery-placement";

function compact(mesh: THREE.InstancedMesh, keep: (matrix: number[]) => boolean) {
  const matrix = new THREE.Matrix4();
  const colors = mesh.instanceColor?.array;
  let write = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    if (!keep(matrix.elements)) continue;
    if (write !== i) {
      mesh.setMatrixAt(write, matrix);
      colors?.copyWithin(write * 3, i * 3, i * 3 + 3);
    }
    write++;
  }
  mesh.count = write;
}

// Consecutive pairs of line vertices form each uninterrupted cable. Keep
// every sagging segment together, and only if both crossarms survived.
function fitCables(lines: THREE.LineSegments, sites: SceneryPlacement) {
  const pos = lines.geometry.getAttribute("position");
  const supported = (i: number) => sites.nearby("utility", pos.getX(i), pos.getZ(i), 1);
  let write = 0;
  for (let i = 0; i < pos.count;) {
    const start = i;
    i += 2;
    while (i < pos.count && pos.getX(i) === pos.getX(i - 1) && pos.getZ(i) === pos.getZ(i - 1)) i += 2;
    if (!supported(start) || !supported(i - 1)) continue;
    pos.array.copyWithin(write * 3, start * 3, i * 3);
    write += i - start;
  }
  lines.geometry.setDrawRange(0, write);
}

/** Boulevard emits one cylinder batch containing grounded stems followed by
 * their branches. Use the actual instance bases, before VisibleScenery takes
 * its snapshot, so there is no second procedural seed or per-frame mesh scan. */
export function fitBoulevard(group: THREE.Group, sites: SceneryPlacement) {
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.InstancedMesh && mesh.geometry instanceof THREE.CylinderGeometry)) continue;
    let keep = false;
    compact(mesh, m => {
      if (Math.abs(m[13] * 2 - m[5]) < 0.001) {
        // Utility poles are the thin uprights (0.105 m), trunks are 0.20–0.21 m.
        keep = !!sites.place(m[0] < 0.15 ? "utility" : "tree", m[12], m[14], m[5]);
      }
      return keep;
    });
  }
  for (const mesh of group.children) {
    if (mesh instanceof THREE.LineSegments) fitCables(mesh, sites);
    if (!(mesh instanceof THREE.InstancedMesh)) continue;
    if (mesh.geometry instanceof THREE.PlaneGeometry) {
      // Leaf clusters are offset up to 1.6 m from the stem. Fronds are centred.
      compact(mesh, m => !!sites.nearby("tree", m[12], m[14], 1.61));
    } else if (mesh.geometry instanceof THREE.BoxGeometry) {
      compact(mesh, m => {
        if (m[13] > 1) return !!sites.nearby("utility", m[12], m[14], 0);
        // Square grates sit above the curbs, paving and drains.
        return m[13] < 0.1 || !!sites.nearby("tree", m[12], m[14], 0);
      });
    }
  }
  return group;
}
