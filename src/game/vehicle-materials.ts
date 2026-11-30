import * as THREE from "three";
import { FACTORY_LOOK, VEHICLE_CATALOG, type VehicleLook } from "./vehicle-customization";
import type { CarSpec } from "./types";

const applyLook = new WeakMap<THREE.Object3D, (look: Readonly<VehicleLook>, rewardColor?: number) => void>();
const textures = new Map<string, { texture: THREE.Texture; ready: boolean }>();
const loader = new THREE.TextureLoader();

function textureFor(url: string, color: boolean) {
  const cached = textures.get(url);
  if (cached) return cached;
  const entry = { texture: loader.load(url, () => { entry.ready = true; }), ready: false };
  entry.texture.flipY = false; // The authored atlases use glTF UV0 coordinates.
  entry.texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  entry.texture.anisotropy = 4;
  textures.set(url, entry);
  return entry;
}

function paintMaterial(root: THREE.Object3D, name: string): THREE.MeshStandardMaterial | undefined {
  let found: THREE.MeshStandardMaterial | undefined;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    found ??= materials.find((item): item is THREE.MeshStandardMaterial => item instanceof THREE.MeshStandardMaterial && item.name === name);
  });
  return found;
}

export function prepareVehicleAppearance(root: THREE.Object3D, spec: CarSpec): boolean {
  const catalog = VEHICLE_CATALOG[spec.glb];
  if (!catalog) return false;
  const atlas = catalog.paintMask;
  const material = paintMaterial(root, catalog.material);
  if (!material) return false;

  if (atlas && material.map) {
    const mask = { value: null as THREE.Texture | null };
    const graphic = { value: null as THREE.Texture | null };
    const color = { value: new THREE.Color() };
    const paintEnabled = { value: false };
    const graphicEnabled = { value: false };
    const factoryMap = material.map;
    const factoryNormalScale = material.normalScale.clone();
    let installed = false;
    function installShader() {
      if (installed) return;
      installed = true;
      material!.customProgramCacheKey = () => "vehicle-uv0-appearance-v1";
      material!.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, { vehiclePaintMask: mask, vehicleGraphic: graphic,
          vehicleColor: color, vehiclePaintEnabled: paintEnabled, vehicleGraphicEnabled: graphicEnabled });
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>
            uniform sampler2D vehiclePaintMask;
            uniform sampler2D vehicleGraphic;
            uniform vec3 vehicleColor;
            uniform bool vehiclePaintEnabled;
            uniform bool vehicleGraphicEnabled;`)
          .replace("#include <map_fragment>", `#include <map_fragment>
            float vehicleCoverage = 0.0;
            if (vehiclePaintEnabled) {
              vehicleCoverage = texture2D(vehiclePaintMask, vMapUv).r;
              float factoryShade = .78 + .46 * max(diffuseColor.b, max(diffuseColor.r, diffuseColor.g));
              diffuseColor.rgb = mix(diffuseColor.rgb, vehicleColor * factoryShade, vehicleCoverage);
            }
            if (vehicleGraphicEnabled) {
              vec4 decal = texture2D(vehicleGraphic, vMapUv);
              diffuseColor.rgb = mix(diffuseColor.rgb, decal.rgb, decal.a * vehicleCoverage);
            }`)
          .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
            metalnessFactor = mix(metalnessFactor, .31, vehicleCoverage);`)
          .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, .44, vehicleCoverage);`);
      };
      material!.needsUpdate = true;
    }

    const rims: THREE.Object3D[] = [];
    root.traverse((object) => { if (/^rim_.+_(FL|FR|RL|RR)$/.test(object.name)) rims.push(object); });
    applyLook.set(root, (look, rewardColor) => {
      for (const rim of rims) rim.visible = rim.name.startsWith("rim_" + look.rims + "_");
      const paint = catalog.paints.find((option) => option.id === look.paint);
      const reward = rewardColor === undefined ? undefined : catalog.rewardWraps?.[rewardColor];
      const wrap = catalog.wraps.find((option) => option.id === look.wrap) ?? reward;
      const tint = paint?.color ?? wrap?.color;
      const paintAsset = tint === undefined ? undefined : textureFor(atlas, false);
      const graphicAsset = wrap && textureFor(wrap.url, true);
      material.normalScale.copy(factoryNormalScale).multiplyScalar(graphicAsset ? .58 : 1);
      color.value.setHex(tint ?? spec.color);
      mask.value = paintAsset?.texture ?? factoryMap;
      graphic.value = graphicAsset?.texture ?? factoryMap;
      paintEnabled.value = !!paintAsset?.ready;
      graphicEnabled.value = !!graphicAsset?.ready;
      if (paintAsset || graphicAsset) installShader();
      if (installed) {
        // The GLB remains renderable on its factory texture while an optional WebP arrives.
        material.onBeforeRender = () => {
          paintEnabled.value = !!paintAsset?.ready;
          graphicEnabled.value = !!graphicAsset?.ready;
        };
      }
    });
  } else {
    const factoryMap = material.map;
    applyLook.set(root, (look) => {
      const paint = catalog.paints.find((option) => option.id === look.paint);
      const wrap = catalog.wraps.find((option) => option.id === look.wrap);
      const previous = material.map;
      material.map = wrap ? textureFor(wrap.url, true).texture : factoryMap;
      material.color.setHex(wrap?.color ?? paint?.color ?? spec.color);
      if (Boolean(previous) !== Boolean(material.map)) material.needsUpdate = true;
    });
  }
  applyLook.get(root)!(spec.vehicleLook ?? FACTORY_LOOK, spec.liveryColor);
  return true;
}

export function setVehicleAppearance(root: THREE.Object3D, look: Readonly<VehicleLook>, rewardColor?: number): void {
  applyLook.get(root)?.(look, rewardColor);
}
