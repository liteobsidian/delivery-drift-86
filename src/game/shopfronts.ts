import * as THREE from "three";
import type { CityBuildingSite } from "./city-building-layout";
import type { RoadSpatialIndex } from "./road-spatial-index";
import type { WorldMapId } from "./types";
import { REFLECTED } from "./pavement";

const signs = {
  krasnodar: ["ХЛЕБ", "ЮЖНЫЙ", "КЛЮЧИ", "ФОТО 86", "ШИНОМОНТАЖ", "АТЕЛЬЕ", "КОФЕ", "ЦВЕТЫ"],
  sochi: ["ПЕКАРНЯ", "ПРИЧАЛ", "БОКС 23", "ОТЕЛЬ", "СЕРВИС", "МОРЕ", "КОФЕ", "ФРУКТЫ"],
  kazan: ["ЧАЙНАЯ", "БАЗАР", "ДИСКИ", "КАЗАНЬ", "МОТОР", "БАКАЛЕЯ", "КОФЕ", "ЦВЕТЫ"],
  spb: ["БУЛОЧНАЯ", "НЕВА", "КНИГИ", "ФОТО", "МАСТЕРСКАЯ", "АНТИКВАР", "КОФЕ", "ЦВЕТЫ"],
  tokyo: ["RAMEN", "NIGHT OWL", "TURBO", "FILM 86", "AUTO LAB", "RECORDS", "KISSATEN", "ARCADE"],
  yokohama: ["DOCK 8", "MARINE", "TYRES", "PIER 86", "AUTO LAB", "EXPORT", "COFFEE", "FISH CO."],
};
const inks = ["#a03921", "#186261", "#252c39", "#793741", "#333848", "#936338", "#245253", "#743a57"];

function shopAtlas(city: WorldMapId) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 1024;
  const g = tile.getContext("2d")!;
  let seed = 92;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const box = (x: number, y: number, w: number, h: number, color: string | CanvasGradient) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  for (let i = 0; i < 8; i++) {
    g.save();
    g.translate((i % 2) * 512, (i >> 1) * 256);
    const accent = inks[i];
    const steel = "#17232b";
    const neon = city === "tokyo" ? ["#ff845e", "#96ffff", "#ff455f", "#ffa4df"][i % 4] : "#ffedc7";
    box(0, 0, 512, 256, steel);
    box(5, 3, 502, 47, accent);
    box(6, 5, 500, 2, "#ffffff65");
    // Recessed shop interiors with painted ceiling lights, hanging bulbs and shelves.
    const room = g.createLinearGradient(0, 60, 0, 235);
    room.addColorStop(0, "#101a23");
    room.addColorStop(0.52, i % 3 ? "#8b5431" : "#34515c");
    room.addColorStop(1, "#141921");
    box(10, 58, 492, 180, room);
    for (let j = 0; j < 12; j++) {
      let x = 22 + 42 * j;
      box(x, 73, 3, 150, "#191716");
      for (let k = 0; k < 4; k++) {
        const y = 119 + k * 25;
        box(x, y, 42, 5, "#201913");
        for (let p = 0; p < 6; p++) {
          const h = 7 + random() * 11;
          box(
            x + 3 + p * 6,
            y - h,
            3 + random() * 3,
            h,
            ["#bd8e57", "#6a5a46", "#e7c882", "#a54b37", "#43434c"][Math.floor(random() * 5)],
          );
        }
      }
    }
    for (let j = 0; j < 7; j++) {
      const x = 45 + j * 70,
        y = 77 + random() * 18;
      box(x, 58, 2, y - 58, steel);
      g.shadowBlur = 15;
      g.shadowColor = "#ff9526";
      box(x - 10, y, 22, 6, "#fff8cd");
      g.shadowBlur = 0;
    }
    const tint = g.createLinearGradient(0, 54, 10, 218);
    tint.addColorStop(0, "#122134ef");
    tint.addColorStop(0.43, "#34627a80");
    tint.addColorStop(0.55, "#081924bc");
    tint.addColorStop(1, "#07111755");
    box(10, 55, 492, 184, tint);
    for (let j = 0; j < 6; j++) {
      const x = 16 + j * 82;
      box(x, 57, 6, 180, "#0f1b23");
      box(x + 6, 57, 2, 172, "#d4e5e858");
      box(x + 12, 57, 9, 166, "#c6ebff14");
    }
    box(10, 106, 492, 4, steel);
    box(10, 221, 492, 28, accent);
    box(10, 221, 492, 2, "#ffffff80");
    box(180, 104, 86, 147, steel);
    box(187, 112, 71, 123, "#354554");
    box(190, 116, 65, 112, "#1b2c36");
    box(249, 173, 4, 23, "#d4ab72");
    box(205, 145, 28, 13, accent);
    box(208, 149, 22, 2, neon);
    if (i === 4 || i === 2 || (city === "yokohama" && i % 2)) {
      box(14, 59, 335, 187, "#252e3a");
      for (let y = 61; y < 244; y += 7) {
        box(14, y, 335, 3, "#445261");
        box(14, y + 3, 335, 1, "#657282");
      }
      g.fillStyle = "#cdd4db84";
      g.font = "italic 900 78px sans-serif";
      g.fillText(i === 4 ? "086" : "23", 102, 185);
      for (let y = 58; y < 242; y += 19) box(14, y, 10, 10, "#e39939");
    }
    g.fillStyle = neon;
    g.textAlign = "center";
    g.font = "900 38px sans-serif";
    g.shadowColor = neon;
    g.shadowBlur = city === "tokyo" ? 9 : 3;
    g.fillText(signs[city][i], 256, 40, 370);
    for (const x of [30, 452]) for (let dy = 0; dy < 3; dy++) box(x, 18 + dy * 8, 30, 3, neon);
    g.restore();
  }
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

type Front = { x: number; z: number; parts: { matrix: THREE.Matrix4; color: THREE.Color }[] };

// Shop glass is two triangles per frontage. Only the nearby three-dimensional
// metalwork is submitted to the GPU, including while watching a replay.
export class Shopfronts {
  readonly group = new THREE.Group();
  private readonly fronts: Front[] = [];
  private readonly trim: THREE.InstancedMesh;
  private lastX = Infinity;
  private lastZ = Infinity;
  private readonly glass: THREE.MeshLambertMaterial;

  constructor(city: WorldMapId, sites: CityBuildingSite[], index: RoadSpatialIndex) {
    this.group.name = "street-level";
    const positions: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    const dummy = new THREE.Object3D();
    let seed = 7777;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (const site of sites) {
      let best = 9,
        side = -1;
      for (let i = 0; i < 4; i++) {
        const yaw = -site.rotation + (i * Math.PI) / 2;
        for (let d = 1.5; d < best; d += 1.2) {
          const r = d + (i % 2 ? site.width : site.depth) / 2;
          if (index.covers(site.x + Math.sin(yaw) * r, site.z + Math.cos(yaw) * r, 0.1)) {
            best = d;
            side = i;
            break;
          }
        }
      }
      if (side < 0) continue;
      const yaw = -site.rotation + (side * Math.PI) / 2,
        c = Math.cos(yaw),
        s = Math.sin(yaw);
      const width = side % 2 ? site.depth : site.width;
      const depth = side % 2 ? site.width : site.depth;
      const x = site.x + s * depth * 0.5,
        z = site.z + c * depth * 0.5;
      const front: Front = { x, z, parts: [] };
      this.fronts.push(front);
      const add = (u: number, y: number, v: number, w: number, h: number, d: number, tint: number, slope = 0) => {
        dummy.position.set(x + c * u + s * v, y, z - s * u + c * v);
        dummy.rotation.set(slope, yaw, 0, "YXZ");
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        front.parts.push({ matrix: dummy.matrix.clone(), color: new THREE.Color(tint) });
      };
      const steel = 0x263344,
        stone = 0xb3a99a;
      const top =
        site.height *
        {
          krasnodar: 0.78,
          sochi: site.variant ? 0.97 : 0.72,
          kazan: site.variant ? 0.69 : 0.92,
          spb: 0.79,
          yokohama: 0.72,
          tokyo: 0.87,
        }[city];
      if (city !== "tokyo") {
        add(0, top - 0.12, -0.08, width, 0.19, 0.38, stone);
        add(0, top - 0.26, 0.01, width, 0.09, 0.19, steel);
        add(width * 0.47, top * 0.48, 0.04, 0.088, top * 0.96, 0.094, steel);
      }
      if (random() < 0.55) {
        const u = (random() - 0.5) * width * 0.65;
        add(u, site.height + 0.31, -depth * 0.47, 0.35, 0.76, 0.45, 0x765049);
        add(u, site.height + 0.71, -depth * 0.47, 0.5, 0.1, 0.6, steel);
      }
      const height = Math.min(3.13, top - 0.17);
      const shop = random() < (city === "tokyo" ? 0.95 : city === "yokohama" ? 0.45 : 0.64);
      if (shop) {
        const type = Math.floor(random() * 8);
        const w = width * 0.91;
        const start = positions.length / 3;
        for (const [a, b] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]) {
          positions.push(
            x + c * (a - 0.5) * w + s * 0.048,
            0.085 + (height - 0.085) * b,
            z - s * (a - 0.5) * w + c * 0.048,
          );
          uv.push(((type % 2) + 0.006 + a * 0.988) / 2, 1 - ((type >> 1) + 0.994 - b * 0.988) / 4);
        }
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
        add(0, height + 0.015, 0.06, w + 0.13, 0.097, 0.37, steel);
        add(0, 0.15, 0.1, w + 0.17, 0.16, 0.28, steel);
        add(0, height * 0.8, 0.08, w, 0.071, 0.32, steel);
        for (const u of [-0.5, 0.5]) add(u * w, height * 0.5, 0, 0.117, height, 0.28, steel);
        if (type === 0 || type >= 5) {
          const accent = parseInt(inks[type].slice(1), 16);
          for (let j = -5; j <= 5; j++) {
            add((j * w) / 11, height * 0.8 - 0.135, 0.45, w / 11 + 0.001, 0.05, 0.91, j % 2 ? accent : 0xe9d2af, 0.34);
          }
          add(0, height * 0.8 - 0.33, 0.86, w, 0.12, 0.046, accent);
        } else {
          add(-0.093 * w, 1.21, 0.06, 0.098, 2.14, 0.19, steel);
          add(0.094 * w, 1.21, 0.06, 0.098, 2.14, 0.19, steel);
        }
      }
      if (top > 4.65 && city !== "tokyo" && random() < 0.72) {
        const y = Math.min(top - 0.79, 3.54);
        add(0.5, y, 0, width * 0.56, 0.18, 1.38, stone);
        add(0.5, y + 0.66, 0.63, width * 0.56, 0.058, 0.07, steel);
        for (let i = -5; i <= 5; i++) add(0.5 + i * width * 0.054, y + 0.33, 0.63, 0.03, 0.66, 0.032, steel);
        for (const d of [-1, 1]) add(0.5 + d * width * 0.275, y + 0.66, 0.31, 0.06, 0.06, 0.64, steel);
        const ac = -width * 0.34;
        add(ac, y + 0.48, 0.19, 0.86, 0.55, 0.42, 0xc3bdb3);
        for (let j = -2; j < 3; j++) add(ac, y + 0.48 + j * 0.074, 0.41, 0.69, 0.038, 0.03, steel);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const map = shopAtlas(city);
    this.glass = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: 0xffe6d3 });
    const windows = new THREE.Mesh(geo, this.glass);
    windows.receiveShadow = true;
    windows.layers.enable(REFLECTED);
    this.trim = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 4096);
    this.trim.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trim.count = 0;
    this.trim.frustumCulled = false;
    this.trim.receiveShadow = true;
    this.group.add(windows, this.trim);
  }
  update(x: number, z: number, night: boolean) {
    this.glass.emissiveIntensity = night ? 1.32 : 0.17;
    if ((x - this.lastX) ** 2 + (z - this.lastZ) ** 2 < 25) return;
    this.lastX = x;
    this.lastZ = z;
    let count = 0;
    for (const front of this.fronts) {
      if ((x - front.x) ** 2 + (z - front.z) ** 2 > 72 * 72) continue;
      if (count + front.parts.length > this.trim.instanceMatrix.count) break;
      for (const part of front.parts) {
        this.trim.setMatrixAt(count, part.matrix);
        this.trim.setColorAt(count++, part.color);
      }
    }
    this.trim.count = count;
    this.trim.instanceMatrix.needsUpdate = true;
    if (this.trim.instanceColor) this.trim.instanceColor.needsUpdate = true;
  }
}
