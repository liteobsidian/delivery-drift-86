import * as THREE from "three";
import { K06_ROUTE, KRASNODAR_LAYOUT } from "./layout";

function box(parent: THREE.Object3D, material: THREE.Material,
  x: number, y: number, z: number, w: number, h: number, d: number,
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function batchBoxes(root: THREE.Group, excluded: readonly THREE.Object3D[] = []) {
  const boxGroups = new Map<THREE.Material, THREE.Mesh<THREE.BoxGeometry, THREE.Material>[]>();
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !(node.geometry instanceof THREE.BoxGeometry)) return;
    let parent: THREE.Object3D | null = node.parent;
    while (parent && parent !== root) {
      if (excluded.includes(parent)) return;
      parent = parent.parent;
    }
    const group = boxGroups.get(node.material) ?? [];
    group.push(node);
    boxGroups.set(node.material, group);
  });
  const toRoot = root.matrixWorld.clone().invert();
  for (const [material, meshes] of boxGroups) {
    const instances = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, meshes.length);
    meshes.forEach((mesh, index) => {
      const { width, height, depth } = mesh.geometry.parameters;
      const matrix = toRoot.clone().multiply(mesh.matrixWorld).scale(new THREE.Vector3(width, height, depth));
      instances.setMatrixAt(index, matrix);
      mesh.removeFromParent();
      mesh.geometry.dispose();
    });
    instances.computeBoundingSphere();
    root.add(instances);
  }
}

function nameplate(text: string, w: number, h: number, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#e3d39c";
  ctx.lineWidth = 3;
  ctx.strokeRect(7, 7, 498, 82);
  ctx.fillStyle = "#fff8de";
  ctx.font = "bold 37px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 48, 480);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, emissive: 0xe3bd70, emissiveIntensity: 0.14 }));
}

function markLine(group: THREE.Group, material: THREE.Material, points: readonly { x: number; z: number }[]) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const mark = box(group, material, (a.x + b.x) / 2, 0.026, (a.z + b.z) / 2,
      0.22, 0.02, Math.hypot(a.x - b.x, a.z - b.z));
    mark.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
  }
}

export function buildKrasnodarScenery() {
  const asphaltPaint = new THREE.MeshStandardMaterial({ color: 0xe9ae48, roughness: 0.9 });
  const stone = new THREE.MeshStandardMaterial({ color: 0xa39b88 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x45535b });
  const glass = new THREE.MeshStandardMaterial({ color: 0x203646, roughness: 0.24 });
  const tramRed = new THREE.MeshStandardMaterial({ color: 0xa7312f });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xe5d6b3 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc48158 });
  const overalls = new THREE.MeshStandardMaterial({ color: 0x388b81 });
  const group = new THREE.Group();
  group.name = "krasnodar-street-details";
  const tram = new THREE.Group();
  tram.name = "k-red-street-tram";
  tram.position.z = -159;
  for (const z of [-160, -158]) box(group, steel, -61, 0.05, z, 178, 0.07, 0.12);
  for (let x = -148; x <= 28; x += 2.5) box(group, stone, x, 0.02, -159, 0.35, 0.06, 3);
  box(tram, tramRed, 0, 1, 0, 11, 1.65, 2.75);
  box(tram, ivory, 0, 3.04, 0, 11, 0.48, 2.77);
  box(tram, tramRed, 0, 2.17, 0, 10.85, 1.47, 2.63);
  for (const z of [-1.34, 1.34]) {
    for (let i = -4; i <= 4; i += 2) box(tram, glass, i, 2.26, z, 1.59, 0.89, 0.04);
  }
  for (const x of [-5.45, 5.45]) box(tram, glass, x, 2.26, 0, 0.04, 0.87, 2.1);
  group.add(tram);

  const crossing = new THREE.Group();
  crossing.name = "k-avenue-underpass";
  crossing.position.set(-11, 0, -85);
  box(crossing, stone, 0, 5.25, 0, 25, 1.05, 7);
  for (const x of [-11, 11]) box(crossing, stone, x, 2.5, 0, 3.7, 5, 7);
  const avenue = nameplate("УЛИЦА КРАСНАЯ", 8.5, 1.45, "#25434d");
  avenue.position.set(0, 5.35, -3.55);
  group.add(crossing);
  crossing.add(avenue);

  const square = new THREE.Group();
  square.position.set(-25, 0, 165);
  square.name = "k-main-square-silhouette";
  box(square, stone, 0, 0.36, 0, 31, 0.7, 6);
  box(square, ivory, 0, 6.8, 0, 30, 13, 5);
  for (let x = -12; x <= 12; x += 4) {
    box(square, stone, x, 4.7, -2.7, 0.55, 9.2, 0.6);
    box(square, glass, x + 1.6, 9.2, -2.57, 1.2, 2.2, 0.2);
  }
  box(square, stone, 0, 13.2, 0, 31, 0.55, 5.25);
  const squareName = nameplate("ГЛАВНАЯ ГОРОДСКАЯ ПЛОЩАДЬ", 12, 1.55, "#3c4c51");
  squareName.position.set(0, 11.6, -2.61);
  square.add(squareName);
  group.add(square);

  const showRoad = KRASNODAR_LAYOUT.roads.find(road => road.id === "k-timur-yard")!;
  markLine(group, asphaltPaint, [{ x: 6.94, z: -40 }, ...showRoad.points.slice(1, 3), { x: 21, z: -24.26 }]);
  const shelter = new THREE.Group();
  shelter.name = "k-timur-protected-observer";
  shelter.position.set(5.5, 0, -29.5);
  shelter.rotation.y = -0.5;
  box(shelter, stone, 0, 0.15, 0, 4, 0.3, 2.1);
  for (const x of [-1.8, 1.8]) box(shelter, steel, x, 0.59, -0.81, 0.13, 0.85, 0.13);
  box(shelter, asphaltPaint, 0, 0.96, -0.82, 3.7, 0.14, 0.14);
  box(shelter, overalls, 0, 0.78, 0.15, 0.43, 0.96, 0.29);
  box(shelter, skin, 0, 1.42, 0.15, 0.27, 0.30, 0.27);
  const arm = new THREE.Group();
  arm.position.set(0.23, 1.19, 0.15);
  box(arm, overalls, 0, 0.2, 0, 0.14, 0.43, 0.14);
  box(arm, skin, 0, 0.45, 0, 0.15, 0.12, 0.13);
  shelter.add(arm);
  const showSign = nameplate("ПОКАЗ / ОБЪЕЗД", 3.8, 0.7, "#235f56");
  showSign.position.set(0, 2.1, 0.51);
  shelter.add(showSign);
  group.add(shelter);

  const deliveryBays = [
    { x: 21, z: -16.5, heading: 0 },
    { x: -12, z: 55, heading: Math.PI / 3 },
    { x: -106, z: 111, heading: Math.PI / 2 },
  ];
  for (const bay of deliveryBays) {
    const outline = new THREE.Group();
    outline.position.set(bay.x, 0, bay.z);
    outline.rotation.y = bay.heading;
    markLine(outline, asphaltPaint, [{ x: -2.35, z: -3.2 }, { x: -2.35, z: 3.2 }, { x: 2.35, z: 3.2 },
      { x: 2.35, z: -3.2 }, { x: -2.35, z: -3.2 }]);
    group.add(outline);
  }
  for (const gate of K06_ROUTE.gates) {
    const { center, forwardXZ, halfWidth, probe } = gate;
    const mark = box(group, probe === "nose" ? ivory : asphaltPaint, center.x, center.y + 0.035, center.z,
      halfWidth * 2, 0.035, probe === "nose" ? 0.31 : 0.19);
    mark.rotation.y = Math.atan2(forwardXZ.x, forwardXZ.z);
  }

  const finish = nameplate("ВОРОТА МАСТЕРСКОЙ", 10.4, 1.7, "#344850");
  finish.name = "k06-workshop-finish-sign";
  finish.position.set(33, 4.65, -38);
  group.add(finish);
  for (const x of [22.2, 43.8]) box(group, steel, x, 2.4, -38, 0.38, 4.8, 0.38);
  box(group, steel, 33, 5.55, -38, 22.4, 0.4, 0.44);
  batchBoxes(group, [tram, arm]);
  batchBoxes(tram);
  tram.position.x = -61;
  return {
    group,
    update(time: number) {
      tram.position.x = -61 + 74 * Math.sin(time / 19);
      arm.rotation.z = -0.47 + Math.sin(time * 5) * 0.65;
    },
  };
}
