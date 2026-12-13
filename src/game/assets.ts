import { streetCar } from "./vehicle/street-cars";
import * as THREE from "three";

import { loadGlbModel } from "./glb";
import type { HeroModelKey } from "./types";

// One GLB per car. Individual cars are requested by the game when needed.
import ae86Url from "../assets/vehicles2-meshopt/ae86-rig.glb?url";
import supraUrl from "../assets/vehicles2-meshopt/supra-rig.glb?url";
import supraA90Url from "../assets/vehicles2-meshopt/supra-a90-rig.glb?url";
import silviaUrl from "../assets/vehicles2-meshopt/silvia-rig.glb?url";
import rx7Url from "../assets/vehicles2-meshopt/rx7-rig.glb?url";
import z350Url from "../assets/vehicles2-meshopt/350z-rig.glb?url";
import r32Url from "../assets/vehicles2-meshopt/r32-rig.glb?url";
import m4Url from "../assets/vehicles2-meshopt/m4-g82.glb?url";
import r34Url from "../assets/vehicles2-meshopt/r34-rig.glb?url";
import nsxUrl from "../assets/vehicles2-meshopt/nsx-rig.glb?url";
import evoUrl from "../assets/vehicles2-meshopt/evo-rig.glb?url";
import subaruUrl from "../assets/vehicles2-meshopt/subaru-va-rig.glb?url";
import ladaUrl from "../assets/vehicles2-meshopt/vaz2107-rig.glb?url";
import trafficSedanUrl from "../assets/vehicles2-meshopt/traffic-quaternius-sedan.glb?url";
import trafficCompactUrl from "../assets/vehicles2-meshopt/traffic-quaternius-compact.glb?url";
import trafficSuvUrl from "../assets/vehicles2-meshopt/traffic-quaternius-suv.glb?url";
import trafficTaxiUrl from "../assets/vehicles2-meshopt/traffic-quaternius-taxi.glb?url";
import policeGlbUrl from "../assets/vehicles2-meshopt/police.glb?url";

export interface LoadedModel {
  /** wrapper group: metre scale, sits on y=0, nose faces local -z */
  root: THREE.Group;
  /** bounding size after normalization */
  size: THREE.Vector3;
}

export interface GameAssets {
  /** civilian cars for traffic */
  traffic: LoadedModel[];
  police: LoadedModel | null;
  midrise: LoadedModel | null;
}

/**
 * Hero cars face local -Z after the configured yaw correction. Rebuilt rigs
 * export in that orientation and supply named wheel hubs.
 */
const HERO_GLBS: Record<HeroModelKey, { url: string; noseRotY: number; len: number }> = {
  ae86: { url: ae86Url, noseRotY: 0, len: 4.2 },
  supra: { url: supraUrl, noseRotY: 0, len: 4.5 },
  "supra-a90": { url: supraA90Url, noseRotY: 0, len: 4.382 },
  silvia: { url: silviaUrl, noseRotY: 0, len: 4.45 },
  rx7: { url: rx7Url, noseRotY: 0, len: 4.4 },
  "350z": { url: z350Url, noseRotY: 0, len: 4.31 },
  r32: { url: r32Url, noseRotY: 0, len: 4.545 },
  "m4-g82": { url: m4Url, noseRotY: Math.PI, len: 4.794 },
  r34: { url: r34Url, noseRotY: 0, len: 4.6 },
  nsx: { url: nsxUrl, noseRotY: 0, len: 4.4 },
  evo: { url: evoUrl, noseRotY: 0, len: 4.5 },
  vaz2107turbo: { url: ladaUrl, noseRotY: 0, len: 4.16 },
  subaru: { url: subaruUrl, noseRotY: 0, len: 4.595 },
};

const TRAFFIC_GLBS: { url: string; noseRotY: number; len: number }[] = [
  { url: trafficSedanUrl, noseRotY: Math.PI, len: 4.45 },
  { url: trafficCompactUrl, noseRotY: Math.PI, len: 4.15 },
  { url: trafficSuvUrl, noseRotY: Math.PI, len: 4.6 },
  { url: trafficTaxiUrl, noseRotY: Math.PI, len: 4.6 },
];


export function loadHeroModel(key: HeroModelKey): Promise<LoadedModel> {
  const { url, noseRotY, len } = HERO_GLBS[key];
  return loadGlbModel(url, { noseRotY, targetLength: len });
}

function trackWorldModel(asset: Promise<LoadedModel>): Promise<LoadedModel | null> {
  return asset.catch((error: unknown) => {
    console.warn("World model unavailable", error);
    return null;
  });
}

export function loadOptionalMidrise(): Promise<LoadedModel | null> {
  return trackWorldModel(import("./midrise-asset").then(module => module.loadMidriseModel()));
}

export async function loadGameAssets(legacy = true): Promise<GameAssets> {

  const [midrise, traffic, police] = await Promise.all([
    legacy ? loadOptionalMidrise() : null,
    Promise.all(TRAFFIC_GLBS.map(({ url, noseRotY, len }, index) => trackWorldModel(
      loadGlbModel(url, { noseRotY, targetLength: len }).then(model => ({
        ...model, root: streetCar(model.root, (["sedan", "compact", "suv", "taxi"] as const)[index]),
      })),
    ))),
    legacy ? trackWorldModel(loadGlbModel(policeGlbUrl, { noseRotY: 0, targetLength: 4.9 })) : null,
  ]);
  if (police) police.root = streetCar(police.root, "police");
  return { traffic: traffic.filter((model) => model !== null), police, midrise };
}
