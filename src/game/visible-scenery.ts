import * as THREE from "three";

// InstancedMesh normally submits the entire city when one house is on screen.
// Keep source transforms for static objects only. Destructible objects retain
// their own mutable buffers. A shadow refresh always sees the full district.
class SceneryBatch {
  private readonly transforms;
  private readonly colors;
  private readonly bounds: THREE.Sphere[] = [];
  constructor(private readonly mesh: THREE.InstancedMesh) {
    this.transforms = mesh.instanceMatrix.array.slice();
    this.colors = mesh.instanceColor?.array.slice();
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const transform = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, transform);
      this.bounds.push(mesh.geometry.boundingSphere!.clone().applyMatrix4(transform));
    }
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
  }
  select(view: THREE.Frustum, all: boolean) {
    let count = 0;
    const { mesh } = this;
    const m = mesh.instanceMatrix.array,
      c = mesh.instanceColor?.array;
    for (let i = 0; i < this.bounds.length; i++) {
      const sphere = this.bounds[i];
      if (!all && !view.intersectsSphere(sphere)) {
        // The wet street reflects the geometry below the camera's lower edge.
        sphere.center.y *= -1;
        const reflected = view.intersectsSphere(sphere);
        sphere.center.y *= -1;
        if (!reflected) continue;
      }
      for (let j = 0; j < 16; j++) m[count * 16 + j] = this.transforms[i * 16 + j];
      if (c && this.colors) for (let j = 0; j < 3; j++) c[count * 3 + j] = this.colors[i * 3 + j];
      count++;
    }
    mesh.count = count;
    for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
      if (!attr || !count) continue;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
}

export class VisibleScenery {
  private readonly batches: SceneryBatch[] = [];
  private readonly view = new THREE.Frustum();
  private readonly vp = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3(Infinity, 0, Infinity);
  private readonly look = new THREE.Quaternion();
  private readonly projection = new THREE.Matrix4();
  private full = false;
  private shadowUpload = false;
  constructor(group: THREE.Group) {
    for (const name of ["city-buildings", "boulevard"]) {
      for (const node of group.getObjectByName(name)?.children ?? []) {
        if (node instanceof THREE.InstancedMesh && node.count > 24) this.batches.push(new SceneryBatch(node));
      }
    }
  }
  update(camera: THREE.PerspectiveCamera, shadow: boolean) {
    // A shadow pass uploads the full instance buffer under the next frame ID.
    // Keep its matching count for that frame, even when mobile skips the mirror.
    if (!shadow && this.shadowUpload) {
      this.shadowUpload = false;
      return;
    }
    this.shadowUpload = shadow;
    if (
      !shadow &&
      !this.full &&
      this.eye.distanceToSquared(camera.position) < 4 &&
      Math.abs(this.look.dot(camera.quaternion)) > 0.9998 &&
      this.projection.equals(camera.projectionMatrix)
    )
      return;
    this.full = shadow;
    this.eye.copy(camera.position);
    this.look.copy(camera.quaternion);
    this.projection.copy(camera.projectionMatrix);
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Hysteresis covers two metres of travel and a small change of heading.
    for (const plane of this.view.planes) plane.constant += 12;
    for (const batch of this.batches) batch.select(this.view, shadow);
  }
}
