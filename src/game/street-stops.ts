import * as THREE from "three";
import type { WorldMapId } from "./types";
import { REFLECTED } from "./pavement";

const signs = {
  krasnodar: ["БУЛКИ", "С МАКОМ", "Саня, ключи! Уже девять."],
  sochi: ["МОРЕ", "В КРОССАХ", "Седьмая серия. Кто в багажнике?"],
  kazan: ["ЧАЙ", "В ДОРОГУ", "Ржавый просил вернуть термос."],
  spb: ["НОСКИ", "ОТ СЛАВИКА", "Вторая пара сухих носков в подарок."],
  yokohama: ["BOX 13", "GARAGE", "В ящике нашёлся ключ на тринадцать."],
  tokyo: ["NEON", "NOODLES", "Красная вилка твоя. Синяя у Мики."],
};

// A shared lightbox print per city. The number 86 is also stamped into the
// canopy and the small vending machine at the end of the bench.
function print(city: WorldMapId) {
  const tile = document.createElement("canvas");
  tile.width = 256;
  tile.height = 512;
  const g = tile.getContext("2d")!;
  const [name, tag] = signs[city];
  const grad = g.createLinearGradient(0, 0, 180, 512);
  grad.addColorStop(0, "#122648");
  grad.addColorStop(0.52, city === "tokyo" ? "#c63889" : "#ec5d38");
  grad.addColorStop(1, "#e69942");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = "#ffeaab";
  g.beginPath();
  g.arc(128, 177, 106, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#161e36";
  for (let i = 0; i < 19; i++) g.fillRect(i * 14, 252 - Math.sin(i * 2.7) * 26, 15, 212);
  g.fillStyle = "#182844";
  g.fillRect(0, 321, 256, 191);
  g.textAlign = "center";
  g.fillStyle = "#ff693d";
  g.font = "italic 1000 130px sans-serif";
  g.fillText("86", 124, 210, 177);
  g.fillStyle = "#fff6da";
  g.font = "italic 900 68px sans-serif";
  g.fillText(name, 124, 352, 222);
  g.font = "bold 36px sans-serif";
  g.fillText(tag, 128, 403, 218);
  g.fillStyle = "#5dfaff";
  for (let i = 0; i < 21; i++) g.fillRect(16 + i * 11, 455, 6, 6);
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Box = { matrix: THREE.Matrix4; tint: number };
export class StreetStops {
  readonly group = new THREE.Group();
  private boxes: Box[] = [];
  private lamps: Box[] = [];
  private ads: Box[] = [];
  private stops: { x: number; z: number }[] = [];
  private seen = false;
  private first?: THREE.Group;
  private time = { value: 0 };

  constructor(private city: WorldMapId) {
    this.group.name = "night-stops";
  }

  near(x: number, z: number, radius: number) {
    return this.stops.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < radius * radius);
  }

  place(x: number, z: number, yaw: number) {
    if (this.stops.length >= 12 || this.near(x, z, 43)) return false;
    this.stops.push({ x, z });
    const origin = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0.098, z);
    const add = (
      batch: Box[],
      tint: number,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      angle = 0,
    ) => {
      const matrix = new THREE.Matrix4().makeRotationY(angle);
      matrix.scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
      batch.push({ matrix: matrix.premultiply(origin), tint });
    };
    const steel = 0x202c3c,
      accent = this.city === "tokyo" ? 0xe44672 : 0xfd6b38;
    const b = this.boxes,
      l = this.lamps;
    for (const i of [-1, 1]) {
      add(b, steel, i * 1.83, 1.36, -0.46, 0.092, 2.7, 0.095);
      add(b, steel, i * 1.83, 1.36, 0.41, 0.068, 2.7, 0.073);
      add(b, steel, i * 0.33 - 0.35, 0.246, 0.05, 0.083, 0.49, 0.5);
    }
    add(b, steel, 0, 2.63, 0, 4.23, 0.155, 1.56);
    add(b, accent, 0, 2.72, 0, 4.25, 0.079, 1.58);
    add(l, 0xffdfa1, 0, 2.54, 0.59, 4.08, 0.044, 0.055);
    add(b, 0x354956, 0, 1.29, -0.47, 3.55, 2.25, 0.056);
    for (let i = 0; i < 6; i++)
      add(
        b,
        0x995031,
        -0.47,
        i < 3 ? 0.52 : 0.7 + 0.133 * (i - 3),
        i < 3 ? 0.21 - 0.155 * i : -0.189,
        1.96,
        0.104,
        0.121,
      );
    for (let j = 0; j < 2; j++) {
      const turn = j === 0 ? 0.465 : -0.465;
      add(b, steel, j === 0 ? -1.635 : 1.635, 1.375, 0, 0.92, 2.32, 0.1, turn);
      add(this.ads, 0xffffff, j === 0 ? -1.6 : 1.6, 1.375, 0.061, 0.84, 2.19, 1, turn);
    }
    // Ticket and cold drinks dispenser.
    add(b, accent, 1, 1, 0.04, 0.806, 1.97, 0.659);
    add(b, steel, 1, 1.372, 0.376, 0.728, 0.916, 0.02);
    add(b, steel, 1, 0.321, 0.377, 0.51, 0.163, 0.02);
    add(l, 0xa0efff, 1.16, 0.71, 0.378, 0.21, 0.091, 0.022);
    for (let j = 0; j < 3; j++) {
      add(l, 0xd1faff, 1, 1.002 + j * 0.282, 0.39, 0.69, 0.031, 0.023);
      for (let i = 0; i < 5; i++)
        add(
          l,
          [0xffbd63, 0x43c1db, 0xd45440][(i + j) % 3],
          0.733 + i * 0.132,
          1.121 + j * 0.282,
          0.397,
          0.077,
          0.143,
          0.025,
        );
    }
    if (this.stops.length === 1) {
      // A lucky ginger cat on the first shelter. Only the raised paw moves.
      const cat = [
        "aa....aa..",
        "aaa..aaa..",
        "aaaaaaaa..",
        "akaaaaak.a",
        "aaawwaaa..",
        ".aawwaa...",
        "..rrrr....",
        ".aawwaa...",
        ".aawwaa.aa",
        "aawwwwaa..",
      ];
      for (const [j, row] of cat.entries())
        for (const [i, pixel] of [...row].entries()) {
          if (pixel === ".") continue;
          const tint = pixel === "a" ? 0xff9f37 : pixel === "k" ? 0x131320 : pixel === "r" ? 0xdb3524 : 0xfff0cc;
          add(b, tint, (i - 4) * 0.123, 3.93 - j * 0.123, 0, 0.124, 0.124, 0.36);
        }
      this.first = new THREE.Group();
      this.first.position.set(x, 3.48, z);
      this.first.rotation.y = yaw;
      const paw = new THREE.Mesh(
        new THREE.BoxGeometry(0.143, 0.46, 0.188),
        new THREE.MeshStandardMaterial({ color: 0xffeed9 }),
      );
      paw.position.set(0.602, 0.125, 0.192);
      this.first.add(paw);
      this.group.add(this.first);
    }
    return true;
  }

  finish() {
    const batch = (data: Box[], geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, data.length);
      data.forEach((v, i) => {
        mesh.setMatrixAt(i, v.matrix);
        mesh.setColorAt(i, new THREE.Color(v.tint));
      });
      mesh.castShadow = mesh.receiveShadow = data === this.boxes;
      mesh.layers.enable(REFLECTED);
      this.group.add(mesh);
      data.length = 0;
    };
    if (this.stops.length) {
      batch(this.boxes, new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.5 }));
      batch(this.lamps, new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false }));
      batch(
        this.ads,
        new THREE.PlaneGeometry(),
        new THREE.MeshBasicMaterial({ map: print(this.city), toneMapped: false }),
      );
    }
    // A small migrating flock on a continuous loop, one draw and no CPU pose updates.
    const vertices: number[] = [];
    for (let i = -6; i <= 6; i++)
      for (const side of [-1, 1]) {
        const x = i * 2.2,
          z = -Math.abs(i) * 2.1,
          y = 22 + Math.sin(i);
        vertices.push(x, y, z + 0.23, x, y, z - 0.19, x + side * 0.65, y + 0.09, z - 0.28);
      }
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    const birds = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { time: this.time },
        side: THREE.DoubleSide,
        vertexShader: `
        uniform float time;
        void main(){
          vec3 p=position;
          float phase=time*.094;
          if(gl_VertexID%3==2)p.y+=.36*sin(12.*time+position.x);
          p.x+=155.*cos(phase); p.z+=148.*sin(phase);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
        fragmentShader: "void main(){gl_FragColor=vec4(.15,.16,.19,1.);}",
      }),
    );
    birds.frustumCulled = false;
    this.group.add(birds);
    return this.group;
  }

  update(time: number) {
    this.time.value = time;
    if (this.first) this.first.children[0].rotation.x = Math.sin(time * 4) * 0.65;
  }

  visit(x: number, z: number) {
    const p = this.stops[0];
    if (!this.seen && p && (p.x - x) ** 2 + (p.z - z) ** 2 < 6 * 6) {
      this.seen = true;
      return signs[this.city][2];
    }
  }
}
