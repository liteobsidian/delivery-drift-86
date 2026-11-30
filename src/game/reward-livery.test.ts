import * as THREE from "three";
import { expect, it } from "vitest";
import { prepareHeroLivery, setCarLiveryColor, setCarLiveryVisible } from "./car-livery";

it("keeps an unlocked AE86 livery visible on an atlas material without engine upgrades", () => {
  const root = new THREE.Group();
  const model = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.4, 4), material);
  model.add(body);
  root.add(model);
  prepareHeroLivery(root, model, "ae86", body, [], 0xf3a648);
  setCarLiveryVisible(root, false);

  const shader = {
    uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>",
    fragmentShader: "#include <common>\n#include <emissivemap_fragment>",
  } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  expect(shader.uniforms.carLiveryEnabled?.value).toBe(true);
  expect(shader.uniforms.carStripeColor?.value.getHex()).toBe(0xf3a648);
  expect(shader.fragmentShader).toContain("mix(diffuseColor.rgb, carStripeColor, paint)");
  setCarLiveryColor(root, 0x45d3c7);
  expect(shader.uniforms.carStripeColor?.value.getHex()).toBe(0x45d3c7);
  setCarLiveryColor(root);
  expect(shader.uniforms.carLiveryEnabled?.value).toBe(false);
});
