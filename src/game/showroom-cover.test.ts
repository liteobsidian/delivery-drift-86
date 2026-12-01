import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CARS } from "./config";
import { buildShowroomCover } from "./showroom-cover";

describe("covered showroom preview", () => {
  it.each(CARS)("$id conceals the car from above and from every side", spec => {
    const cover = buildShowroomCover(spec);
    const box = new THREE.Box3().setFromObject(cover);
    const size = box.getSize(new THREE.Vector3());
    expect(box.min.y).toBeGreaterThanOrEqual(0);
    expect(box.min.y).toBeLessThan(.08);
    expect(size.x).toBeGreaterThan(1.5);
    expect(size.z).toBeGreaterThan(3.9);

    const aim = new THREE.Vector3(0, .13, 0);
    for (const point of [[0, 3, 0], [4, .13, 0], [-4, .13, 0], [0, .13, 4], [0, .13, -4]]) {
      const origin = new THREE.Vector3(...point);
      const ray = new THREE.Raycaster(origin, aim.clone().sub(origin).normalize());
      const [hit] = ray.intersectObject(cover);
      expect(hit?.object).toBeInstanceOf(THREE.Mesh);
      const mesh = hit.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      expect(mesh.material.transparent).toBe(false);
      expect(mesh.material.opacity).toBe(1);
    }
  });

  it("preserves different silhouettes for cars of the same body style", () => {
    const sedan = new THREE.Box3().setFromObject(buildShowroomCover({ id: "evo", body: "sedan" }));
    const classic = new THREE.Box3().setFromObject(buildShowroomCover({ id: "vaz2107turbo", body: "sedan" }));
    expect(sedan.getSize(new THREE.Vector3()).x).toBeGreaterThan(classic.getSize(new THREE.Vector3()).x + .1);
  });
});
