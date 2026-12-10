import * as THREE from "three";
import type { RoadPath } from "./map-layouts";

export interface WetRoadPatch { x: number; z: number; r: number; height: number; dx: number; dz: number; rise: number }
export function wetRoadPatch(road: RoadPath, segment: number, along: number, radius: number, offset = 0): WetRoadPatch {
  const a = road.points[segment], b = road.points[segment + 1];
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const dx = (b.x - a.x) / distance, dz = (b.z - a.z) / distance;
  const bottom = road.elevations?.[segment] ?? 0;
  const rise = (road.elevations?.[segment + 1] ?? 0) - bottom;
  return { x: a.x + dx * along * distance + offset * dz, z: a.z + dz * along * distance - offset * dx,
    height: bottom + rise * along, dx, dz, rise: rise / distance, r: radius };
}

export function tiltWetPatch(mesh: THREE.Object3D, patch: WetRoadPatch): void {
  const normal = new THREE.Vector3(-patch.dx * patch.rise, 1, -patch.dz * patch.rise).normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  mesh.position.set(patch.x, patch.height + 0.048, patch.z);
}
