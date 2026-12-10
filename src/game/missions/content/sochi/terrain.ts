import * as THREE from "three";
import { wetRoadPatch } from "../../../wet-road-visuals";
import { SOCHI_ROADS } from "./layout";

export const SOCHI_WET_PATCHES = [
  wetRoadPatch(SOCHI_ROADS.lower, 1, 0.55, 4.2, 0.3),
  wetRoadPatch(SOCHI_ROADS.lower, 2, 0.43, 4.9, -1.2),
  wetRoadPatch(SOCHI_ROADS.lower, 3, 0.48, 4.1, 1.2),
  wetRoadPatch(SOCHI_ROADS.sprint, 8, 0.49, 5.3),
  wetRoadPatch(SOCHI_ROADS.sprint, 9, 0.51, 4.7, 0.7),
];

export function buildSochiWayfinding(): THREE.Group {
  const group = new THREE.Group();
  group.name = "sochi-season-wayfinding";
  const metal = new THREE.MeshStandardMaterial({ color: 0x6a7478, roughness: 0.6 });
  const sign = (name: string, x: number, z: number, rows: readonly string[], rotation: number, color: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = rows.length > 1 ? 224 : 112;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#e3e7e2";
    context.lineWidth = 6;
    context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
    context.fillStyle = "#f4f4e8";
    context.font = "700 39px sans-serif";
    context.textBaseline = "middle";
    rows.forEach((row, i) => context.fillText(row, 32, 57 + 108 * i));
    if (rows.length === 2) {
      context.fillRect(22, 111, 468, 2);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mount = new THREE.Group();
    mount.name = name;
    mount.position.set(x, 0, z);
    mount.rotation.y = rotation;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.8, 8), metal);
      post.position.set(side * 1.48, 1.9, -0.07);
      mount.add(post);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5 * canvas.height / canvas.width),
      new THREE.MeshBasicMaterial({ map: texture }));
    sign.position.y = 3.65;
    mount.add(sign);
    group.add(mount);
  };
  sign("sochi-road-fork-sign", -125, 10, ["↖ СЕРПАНТИН", "НАБЕРЕЖНАЯ ↗"], -Math.PI / 2, "#20554e");
  sign("sochi-dry-apron-sign", 56, 9.5, ["ПРЯМО · ПОКАЗ", "НАПРАВО · ОБЪЕЗД"], -Math.PI / 2, "#215065");
  sign("sochi-closed-audience-unloading", 49, 9.5, ["ВХОД ЗРИТЕЛЕЙ"], -Math.PI / 2, "#5c4235");
  return group;
}
