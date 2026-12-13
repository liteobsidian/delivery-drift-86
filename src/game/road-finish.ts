import * as THREE from "three";
import { deck, deckHeight, type DeckPoint } from "./deck";
import type { CityLayout } from "./map-layouts";
import type { RoadSpatialIndex } from "./road-spatial-index";

// A longitudinal tile has its own texel density, independent of the city map.
function printLane(id: CityLayout["id"]) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 1024;
  const g = tile.getContext("2d")!;
  let seed = 87371;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const strip = (x: number, width: number, stops: [number, string][]) => {
    const grad = g.createLinearGradient(x, 0, x + width, 0);
    for (const [u, c] of stops) grad.addColorStop(u, c);
    g.fillStyle = grad;
    g.fillRect(x, 0, width, 1024);
  };
  const amber = id === "tokyo" || id === "yokohama" || id === "sochi";
  for (let side = 0; side < 2; side++) {
    g.save();
    if (side) {
      g.translate(1024, 1024);
      g.rotate(Math.PI);
    }
    strip(0, 103, [
      [0, "#070e16f4"],
      [0.42, "#151b2280"],
      [1, "#303a3e00"],
    ]);
    strip(452, 60, [
      [0, "#0b111700"],
      [1, "#101a2259"],
    ]);
    for (const track of [137, 230, 341, 431]) {
      strip(track - 35, 70, [
        [0, "#0a111600"],
        [0.45, "#07122047"],
        [1, "#0a111600"],
      ]);
      for (let j = 0; j < 68; j++) {
        g.fillStyle = random() > 0.34 ? "#07121b16" : "#adaeb012";
        g.fillRect(track + (random() + random() - 1) * 37, random() * 1024, 0.28 + random() * 1.3, 20 + random() * 148);
      }
    }
    // Long tar seals and joins in the resurfaced strip.
    for (const x of [112, 307]) {
      g.fillStyle = "#10162080";
      g.fillRect(x, 0, 1.8, 1024);
      g.fillStyle = "#a6aca833";
      g.fillRect(x + 2, 0, 1, 1024);
    }
    g.fillStyle = "#edeae0d7";
    g.fillRect(46, 0, 9, 1024);
    for (let k = 0; k < 4; k++) g.fillRect(267, k * 256 + 21, 10, 108);
    g.fillStyle = amber ? "#ffb235ed" : "#f3eee1e0";
    g.fillRect(495, 0, 10, 1024);
    for (let y = 42; y < 1024; y += 256) {
      g.fillStyle = "#121a20";
      g.fillRect(489, y, 21, 6);
      g.fillStyle = amber ? "#fff1c1" : "#ffc974";
      g.fillRect(491, y + 1, 17, 3);
    }
    // Raised rim and recessed lattice of a cast iron service cover.
    g.translate(188, side ? 512 : 170);
    g.scale(1, 0.5);
    for (const [r, c] of [
      [33, "#14191fc9"],
      [30, "#918e81"],
      [28, "#111823"],
      [26, "#4f5355"],
    ] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.fill();
    }
    g.rotate(0.63);
    g.clip();
    for (let x = -25; x < 27; x += 6)
      for (let y = -25; y < 27; y += 6) {
        g.fillStyle = "#222a31";
        g.fillRect(x, y, 4, 4);
        g.fillStyle = "#9f9e96";
        g.fillRect(x, y, 4, 1);
      }
    g.restore();
  }
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 5800; i++) {
    const x = [46, 267, 495, 519, 747, 969][i % 6] + random() * 15 - 3;
    g.fillStyle = random() < 0.19 ? "#000b" : "#0005";
    g.fillRect(x, random() * 1024, random() * 2 + 0.22, random() * 3 + 0.4);
  }
  const map = new THREE.CanvasTexture(tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

export function ribbons(layout: CityLayout, index: RoadSpatialIndex) {
  const pos: number[] = [],
    uv: number[] = [],
    rgba: number[] = [],
    indices: number[] = [];
  for (const road of layout.roads) {
    if (road.id === layout.movableBridge?.roadId) continue;
    const sections = deck(road).sections;
    let distance = 0;
    for (let i = 1; i < sections.length; i++) {
      const a = sections[i - 1],
        b = sections[i];
      const length = Math.hypot(b[1].x - a[1].x, b[1].z - a[1].z);
      if (length < 0.1) continue;
      const raised = a[1].y || b[1].y;
      const count = Math.ceil(length / 1.6);
      const put = (p: DeckPoint, q: DeckPoint, f: number, across: number) => {
        const x = p.x + (q.x - p.x) * f,
          z = p.z + (q.z - p.z) * f;
        const y = raised ? (deckHeight(road, x, z) ?? p.y + (q.y - p.y) * f) : 0;
        const blocked =
          index.covers(x, z, 0.15, road) &&
          (y < 0.45 ||
            layout.roads.some(
              (other) => other !== road && other.elevations && Math.abs((deckHeight(other, x, z) ?? -10) - y) < 1.2,
            ));
        pos.push(x, y + (raised ? 0.026 : 0.004), z);
        uv.push(across, (distance + length * f) / 32);
        rgba.push(1, 1, 1, blocked ? 0 : 1);
      };
      for (let j = 0; j <= count; j++) {
        const start = pos.length / 3;
        for (let k = 0; k < 3; k++) put(a[k], b[k], j / count, k * 0.5);
        if (!j) continue;
        for (const v of [start - 3, start - 2]) indices.push(v, v + 4, v + 1, v, v + 3, v + 4);
      }
      distance += length;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(rgba, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({
      map: printLane(layout.id),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  mesh.name = "road-paint";
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}
