import * as THREE from "three";
import { loadHeroModel, type LoadedModel } from "../../src/game/assets";
import { createShowroom } from "../../src/game/showroom";
import type { CarSpec } from "../../src/game/types";
import { GARAGE_PAINTS } from "../../src/game/reward-puzzle";
import { CARS } from "../../src/game/config";
import { FACTORY_LOOK, VEHICLE_CATALOG, type VehicleLook } from "../../src/game/vehicle-customization";
import { prepareVehicleAppearance, setVehicleAppearance } from "../../src/game/vehicle-materials";

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
const scene = new THREE.Scene();
const output = document.createElement("canvas");
const outputContext = output.getContext("2d", { willReadFrequently: true })!;
scene.add(new THREE.HemisphereLight(0xebf0ff, 0x8e7c75, 2.4));
for (const [color, intensity, position] of [
  [0xffe6ce, 3.2, [-4, 5, -4]],
  [0xb2d5ff, 2.0, [4, 3, 5]],
  [0xf8f8ff, 1.1, [1, 3, -6]],
] as const) {
  const light = new THREE.DirectionalLight(color, intensity);
  light.position.set(...position);
  scene.add(light);
}

function draw(subject: THREE.Object3D, size: [number, number], direction: THREE.Vector3): string {
  const bounds = new THREE.Box3().setFromObject(subject);
  const target = bounds.getCenter(new THREE.Vector3());
  const scale = bounds.getSize(new THREE.Vector3());
  const aspect = size[0] / size[1];
  const camera = new THREE.OrthographicCamera(-aspect, aspect, 1, -1, 0.01, 40);
  camera.position.copy(target).addScaledVector(direction, 8);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const transformed = bounds.clone().applyMatrix4(camera.matrixWorldInverse).getSize(new THREE.Vector3());
  const height = Math.max(transformed.y, transformed.x / aspect) * 0.56;
  camera.left = -height * aspect;
  camera.right = height * aspect;
  camera.top = height;
  camera.bottom = -height;
  camera.updateProjectionMatrix();
  renderer.setSize(...size, false);
  scene.add(subject);
  renderer.render(scene, camera);
  scene.remove(subject);
  if (!Number.isFinite(scale.length()) || scale.lengthSq() === 0) throw new Error("Empty preview subject");
  output.width = size[0];
  output.height = size[1];
  outputContext.drawImage(renderer.domElement, 0, 0);
  const { data } = outputContext.getImageData(0, 0, ...size);
  let minX = size[0], minY = size[1], maxX = -1, maxY = -1;
  for (let y = 0; y < size[1]; y++) {
    for (let x = 0; x < size[0]; x++) {
      if (data[(y * size[0] + x) * 4 + 3] < 12) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX || maxY < minY) throw new Error("Blank preview rendered");
  const width = maxX - minX + 1, heightPixels = maxY - minY + 1;
  const fit = Math.min((size[0] - 12) / width, (size[1] - 10) / heightPixels);
  const fitWidth = width * fit, fitHeight = heightPixels * fit;
  outputContext.clearRect(0, 0, ...size);
  outputContext.drawImage(renderer.domElement, minX, minY, width, heightPixels,
    (size[0] - fitWidth) / 2, (size[1] - fitHeight) / 2, fitWidth, fitHeight);
  return output.toDataURL("image/webp", 0.84).split(",")[1];
}

async function waitForTextures(action: () => void) {
  const manager = THREE.DefaultLoadingManager;
  await new Promise<void>((resolve, reject) => {
    let pending = false;
    manager.onStart = () => { pending = true; };
    manager.onLoad = resolve;
    manager.onError = url => reject(new Error(`Failed preview texture ${url}`));
    action();
    if (!pending) resolve();
  }).finally(() => {
    manager.onStart = undefined;
    manager.onLoad = undefined;
    manager.onError = undefined;
  });
}

const apply = (root: THREE.Object3D, look: VehicleLook, reward?: number) =>
  waitForTextures(() => setVehicleAppearance(root, look, reward));

async function drawGarageCard(showroom: ReturnType<typeof createShowroom>, car: CarSpec, model: LoadedModel) {
  const width = 320, height = 140;
  await waitForTextures(() => {
    showroom.setCar(car, { engine: 0, tires: 0, suspension: 0, turbo: 0 }, model);
    showroom.update(0, false, false);
  });
  showroom.frame(width / height, false, true);
  showroom.camera.zoom = 1.55;
  showroom.camera.setViewOffset(width, height, 0, 13, width, height);
  showroom.camera.updateProjectionMatrix();
  showroom.update(0, false, false);
  renderer.setSize(width, height, false);
  renderer.toneMappingExposure = 1.48;
  renderer.render(showroom.scene, showroom.camera);
  renderer.toneMappingExposure = 1.3;
  const image = renderer.domElement.toDataURL("image/webp", 0.84).split(",")[1];
  showroom.clearCar();
  return image;
}

export async function* renderOptions(selected: string[], { roster = false, rosterOnly = false } = {}) {
  let showroom: ReturnType<typeof createShowroom> | undefined;
  try {
    for (const car of CARS) {
      if (selected.length && !selected.includes(car.id)) continue;
      const model = await loadHeroModel(car.glb);
      const { root } = model;
      if (roster) {
        if (!showroom) await waitForTextures(() => { showroom = createShowroom(); });
        yield [`roster/${car.id}.webp`, await drawGarageCard(showroom!, car, model)];
      }
      const catalog = VEHICLE_CATALOG[car.glb];
      if (!rosterOnly && catalog) {
        if (!prepareVehicleAppearance(root, car)) throw new Error(`Can't prepare ${car.id} appearance`);
        const wraps = [
          ...catalog.wraps.map(({ id }) => ({ id, wrap: id })),
          ...GARAGE_PAINTS.filter(({ color }) => catalog.rewardWraps?.[color]).map(({id,color}) => ({
            id: `reward-${id}`, wrap: "none", reward: color,
          })),
        ];
        if (wraps.length) wraps.unshift({ id: "none", wrap: "none" });
        for (const { id, wrap, reward } of wraps) {
          await apply(root, { ...FACTORY_LOOK, wrap }, reward);
          yield [`${car.glb}-wrap-${id}.webp`, draw(root, [280, 126], new THREE.Vector3(-0.74, 0.34, -0.62))];
        }
        if (catalog.rims.length) {
          const hub = root.getObjectByName("hub_center_FL");
          if (!hub) throw new Error(`Missing wheel hub on ${car.id}`);
          const side = Math.sign(hub.getWorldPosition(new THREE.Vector3()).x);
          for (const { id } of [{ id: "factory" }, ...catalog.rims]) {
            await apply(root, { ...FACTORY_LOOK, rims: id });
            const wheel = hub.clone();
            wheel.position.set(0, 0, 0);
            wheel.quaternion.identity();
            yield [`${car.glb}-rims-${id}.webp`, draw(wheel, [112, 90], new THREE.Vector3(side, 0.09, -0.20))];
          }
        }
      }
      root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      });
    }
  } finally {
    showroom?.dispose();
  }
}
