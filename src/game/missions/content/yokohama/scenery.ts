import * as THREE from "three";
import { displayArc, sprint, tandem, YOKOHAMA_LAYOUT } from "./layout";

export function buildPortWayfinding(): THREE.Group {
  const group = new THREE.Group();
  group.name = "yokohama-port-wayfinding";
  const steel = new THREE.MeshStandardMaterial({ color: 0x3d4d55 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xffc15e, roughness: 0.85 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x93d8e6, roughness: 0.85 });
  const stripe = new THREE.BoxGeometry(1, 0.018, 1);
  const mark = (x: number, z: number, width: number, length: number, yaw: number, material = amber) => {
    const mesh = new THREE.Mesh(stripe, material);
    mesh.scale.set(width, 1, length);
    mesh.position.set(x, 0.032, z);
    mesh.rotation.y = yaw;
    group.add(mesh);
  };

  function sign(x: number, z: number, angle: number, line: string, note: string) {
    const scaffold = new THREE.Group();
    scaffold.position.set(x, 0, z);
    scaffold.rotation.y = angle;
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 144;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#143849";
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = "#d9f4f4";
    ctx.lineWidth = 3;
    ctx.strokeRect(7, 7, 498, 130);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#edf9f7";
    ctx.font = "bold 40px sans-serif";
    ctx.fillText(line, 256, 50, 475);
    ctx.font = "bold 23px sans-serif";
    ctx.fillText(note, 256, 102, 475);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.14), new THREE.MeshStandardMaterial({
      map: texture, side: THREE.DoubleSide, emissive: 0x306073, emissiveIntensity: 0.38,
    }));
    plaque.position.y = 3.2;
    scaffold.add(plaque);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 3.2, 0.13), steel);
      post.position.set(side * 3.48, 1.6, 0.08);
      scaffold.add(post);
    }
    group.add(scaffold);
  }

  sign(-151, -143, -Math.PI / 3, "横浜港 / YOKOHAMA", "Порт · движение слева");
  sign(-154, -111, Math.PI, "左側通行", "Проспект открыт");
  sign(-108, -97, -Math.PI / 3, "作業ゲート", "Терминал · по сигналу");
  sign(-46, 34, -Math.PI / 2, "観覧エリア", "Оплачиваемый показ · направо");
  sign(-28, 125, -Math.PI, "大さん橋 / OSANBASHI", "Береговая приёмка");

  for (const z of [-110, -103, -96, -89, -76, -69, -62]) {
    const x = z < -83 ? -145 - ((z + 96) * 0.26) : -150;
    const offset = -3.2;
    mark(x + offset, z, 0.23, 2.0, 0, blue);
    mark(x + offset - 0.35, z + 0.7, 0.22, 1.06, Math.PI / 4, blue);
    mark(x + offset + 0.35, z + 0.7, 0.22, 1.06, -Math.PI / 4, blue);
  }
  for (const road of [displayArc, sprint, tandem]) {
    const count = road === displayArc ? road.points.length : road === sprint ? 4 : 3;
    for (let i = 1; i < count; i++) {
      const a = road.points[i - 1], b = road.points[i];
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      mark((a.x + b.x) / 2, (a.z + b.z) / 2, 0.20, Math.hypot(b.x - a.x, b.z - a.z) - 0.38, yaw);
    }
  }
  const access = YOKOHAMA_LAYOUT.terminalWindow!;
  mark(access.x, access.z, access.width - 0.7, 0.48, access.heading);
  return group;
}
