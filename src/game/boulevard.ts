import {frond} from "./coast";
import * as THREE from "three";
import type { CityLayout } from "./map-layouts";
import type { RoadSpatialIndex } from "./road-spatial-index";
import { CITY_STYLE } from "./city-style";
import { REFLECTED } from "./pavement";

function foliage(random: () => number) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 512;
  const g = tile.getContext("2d")!;
  // Branch clusters darken towards their centre and down into the crown.
  for (let i = 0; i < 100; i++) {
    const angle = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 190;
    const x = 256 + Math.cos(angle) * r,
      y = 256 + Math.sin(angle) * r;
    g.beginPath();
    g.moveTo(256, 375);
    g.quadraticCurveTo(x, y + 75, x, y);
    g.lineWidth = 2.5;
    g.strokeStyle = "#312e1b";
    g.stroke();
    for (let j = 0; j < 175; j++) {
      const dx = (random() + random() - 1) * 69,
        dy = (random() + random() - 1) * 58;
      const light = 18 + random() * 23 + (280 - y) * 0.06 - dy * 0.35;
      g.fillStyle = `hsl(${60 + random() * 23},45%,${light}%)`;
      g.beginPath();
      g.ellipse(x + dx, y + dy, 2 + random() * 5, 2 + random() * 2, random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Part = { matrix: THREE.Matrix4; tint: number };

export function boulevard(layout: CityLayout, index: RoadSpatialIndex,
  stop: (x:number,z:number,yaw:number)=>boolean) {
  const group = new THREE.Group();
  group.name = "boulevard";
  let seed: number = CITY_STYLE[layout.id].seed;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const boxes: Part[] = [],
    leaves: Part[] = [],
    branches: Part[] = [];
  const fronds:Part[]=[];
  const cables: number[] = [];
  const dummy = new THREE.Object3D();
  function part(
    parts: Part[],
    tint: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    tilt = 0,
  ) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, tilt, "YXZ");
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    parts.push({ matrix: dummy.matrix.clone(), tint });
  }
  const port = layout.id === "yokohama";
  const trees: { x: number; z: number }[] = [];
  function tree(x: number, z: number) {
    if (trees.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 38)) return;
    trees.push({ x, z });
    if(layout.id==="sochi" && trees.length%4!==0){
      const h=5.1+Math.abs(Math.sin(z*.45+x))*3.2;
      part(branches,0x835939,x,h*.5,z,.20,h,.20);
      for(let j=0;j<9;j++)part(branches,0x5d402c,x,h-.18*j,z,.29-.011*j,.19,.29-.011*j);
      for(let j=0;j<14;j++){
        const upper=j>=8;
        const size=(upper?2.16:3.26)+.24*Math.sin(x+j);
        part(fronds,upper?0xefefc1:0xadb884,x,h,z,size,size,size,j*2.4+x,upper?.54:-.23+.28*Math.sin(j));
      }
      part(boxes,0x383528,x,.106,z,1.3,.03,1.3);
      return;
    }
    const h = 4 + random() * 2.2;
    const color = random() < 0.22 ? 0xffac55 : random() < 0.45 ? 0xc3de92 : 0xe9ebbd;
    part(branches, 0x645345, x, h * 0.45, z, 0.21, h * 0.9, 0.21);
    for (let k = 0; k < 4; k++) {
      const a = k * 1.57 + random() * 0.7;
      const dx = Math.cos(a),
        dz = -Math.sin(a),
        r = 0.8 + random() * 0.8;
      part(branches, 0x605042, x + dx * r * 0.48, h * 0.78, z + dz * r * 0.48, 0.086, h * 0.59, 0.086, a, -0.53);
      const size = h * (0.76 + random() * 0.46);
      part(
        leaves,
        color,
        x + dx * r,
        h + random() * 1.8,
        z + dz * r,
        size,
        size * 0.94,
        1,
        a + 0.6,
        (random() - 0.5) * 0.8,
      );
    }
    part(leaves, color, x, h + 1.6, z, h, h, 1, random() * 3);
    part(boxes, 0x423e36, x, 0.105, z, 1.35, 0.025, 1.35);
  }
  for (const road of layout.roads)
    for (let i = 1; i < road.points.length; i++) {
      if (road.elevations?.[i] || road.elevations?.[i - 1]) continue;
      const a = road.points[i - 1],
        b = road.points[i];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 3) continue;
      const dx = (b.x - a.x) / length,
        dz = (b.z - a.z) / length,
        yaw = Math.atan2(-dz, dx);
      for (const side of [-1, 1]) {
        const offset = side * (road.width / 2 + 0.18);
        const n = Math.ceil(length / 2.1);
        const originX = a.x - dz * offset,
          originZ = a.z + dx * offset;
        for (let j = 0; j < n; j++) {
          const s = ((j + 0.5) * length) / n;
          const x = originX + dx * s,
            z = originZ + dz * s;
          if (index.covers(x, z, 0.03) || index.covers(x, z, 1.1, road)) continue;
          part(boxes, j % 5 === 0 ? 0xaaa799 : 0xccccbd, x, 0.073, z, length / n - 0.036, 0.146, 0.32, yaw);
          part(
            boxes,
            random() < 0.45 ? 0x928e84 : 0xa39e92,
            x - dz * side * 1.43,
            0.04,
            z + dx * side * 1.43,
            length / n - 0.034,
            0.105,
            2.52,
            yaw,
          );
          if (j % 9 === 3) {
            part(boxes, 0x292c30, x + dz * side * 0.44, 0.012, z - dx * side * 0.44, 1, 0.022, 0.43, yaw);
            for (let l = -3; l <= 3; l++)
              part(
                boxes,
                0x747573,
                x + dz * side * 0.44 + dx * l * 0.132,
                0.028,
                z - dx * side * 0.44 + dz * l * 0.132,
                0.042,
                0.014,
                0.42,
                yaw,
              );
          }
        }
        let last = -1;
        for (let s = 5; s < length - 1; s += 10 + random() * 4) {
          const x = originX + dx * s - dz * side * 1.58,
            z = originZ + dz * s + dx * side * 1.58;
          if (index.covers(x, z, 0.85)) continue;
          if (side === -1 && length > 30 && (last < 0 || s - last > 18)) {
            part(branches, 0x4c4945, x, 3.8, z, 0.105, 7.6, 0.105);
            part(boxes, 0x44454d, x, 7.12, z, 0.15, 0.13, 1.95, yaw);
            if (last >= 0)
              for (const shift of [-0.78, 0, 0.78])
                for (let j = 0; j < 10; j++) {
                  for (const t of [j / 10, (j + 1) / 10]) {
                    const u = (last - s) * (1 - t);
                    cables.push(x + dx * u - dz * shift, 7.17 - 2.2 * t * (1 - t), z + dz * u + dx * shift);
                  }
                }
            last = s;
          } else {
            const leafy = !port && random() < (layout.id === "tokyo" ? 0.48 : 0.93);
            if (s>9 && length-s>4 && !index.covers(x,z,1.56)
              && !index.covers(x+dx*2.15,z+dz*2.15,1.11) && !index.covers(x-dx*2.15,z-dz*2.15,1.11)
              && stop(x,z,yaw+(side>0?Math.PI:0))) continue;
            if (leafy) tree(x,z);
          }
        }
      }
    }
  function batch(parts: Part[], geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    parts.forEach(({ matrix, tint }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(tint));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(REFLECTED);
    group.add(mesh);
  }
  batch(boxes, new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.89 }));
  batch(branches, new THREE.CylinderGeometry(0.63, 1, 1, 7), new THREE.MeshStandardMaterial());
  if(fronds.length){
    const palm=frond();
    batch(fronds,palm.geo,palm.material);
  }
  if (leaves.length)
    batch(
      leaves,
      new THREE.PlaneGeometry(),
      new THREE.MeshLambertMaterial({
        map: foliage(random),
        alphaTest: 0.41,
        side: THREE.DoubleSide,
      }),
    );
  group.add(
    new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(cables, 3)),
      new THREE.LineBasicMaterial({ color: 0x252631, transparent: true, opacity: 0.66 }),
    ),
  );
  return group;
}
