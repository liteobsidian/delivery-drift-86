import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { vehicleOptics, writeStreetBeams, type Civilian } from "./optics";

// Longitudinal mounting planes differ even on the two saloons.
const trim: Record<
  Civilian,
  [front: number, rear: number, grille: number, sill: number, plate: number, width: number]
> = {
  sedan: [2.22, 2.19, 0.47, 0.235, 0.42, 1.79],
  compact: [2.055, 2.07, 0.515, 0.26, 0.49, 1.85],
  suv: [2.26, 2.29, 0.605, 0.35, 0.55, 2.05],
  taxi: [2.411, 2.166, 0.481, 0.242, 0.44, 1.82],
};

function detail(key: Civilian) {
  const [front, rear, grille, sill, plate, width] = trim[key];
  const parts: THREE.BufferGeometry[] = [];
  function box(x: number, y: number, z: number, w: number, h: number, d: number, hex: number) {
    const geo = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const color = new THREE.Color(hex);
    const rgb = new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
    for (let i = 0; i < rgb.count; i++) rgb.setXYZ(i, color.r, color.g, color.b);
    geo.setAttribute("color", rgb);
    parts.push(geo);
  }
  const dark = 0x141d2a,
    chrome = 0xb3bdc6;
  box(0, grille, -front, 0.816, 0.212, 0.077, dark);
  for (let i = -2; i <= 2; i++)
    box(0, grille + i * 0.041, -front - 0.042, 0.784, 0.012, 0.014, i === 2 ? chrome : 0x475161);
  box(0, grille, -front - 0.06, 0.083, 0.062, 0.025, chrome);
  box(0, sill, -front + 0.013, width * 0.72, 0.091, 0.121, dark);
  box(0, plate, rear, 0.62, 0.181, 0.07, dark);
  box(0, plate, rear + 0.04, 0.538, 0.13, 0.017, 0xeeeada);
  // Small embossed 086 and a regional band.
  for (const [i, mask] of ["1111110", "1111111", "1011111"].entries()) {
    const x = (i - 1) * 0.067;
    for (const [j, [dx, dy]] of [
      [0, 2],
      [1, 1],
      [1, -1],
      [0, -2],
      [-1, -1],
      [-1, 1],
      [0, 0],
    ].entries()) {
      if (mask[j] === "1")
        box(x + dx * 0.021, plate + dy * 0.019, rear + 0.05, dx ? 0.012 : 0.044, dx ? 0.04 : 0.012, 0.009, dark);
    }
  }
  box(-0.23, plate, rear + 0.05, 0.034, 0.127, 0.009, 0x36609c);
  box(0, sill + 0.071, rear - 0.025, width * 0.71, 0.109, 0.131, dark);
  for (const side of [-1, 1]) {
    box(side * width * 0.273, sill + 0.084, rear + 0.045, 0.144, 0.035, 0.025, 0xe54432);
    box(side * width * 0.261, sill + 0.053, -front + 0.017, 0.132, 0.029, 0.08, chrome);
    box(side * (width * 0.5 - 0.045), sill + 0.012, 0, 0.076, 0.085, 1.94, dark);
    if (key === "taxi")
      for (let i = 0; i < 14; i++)
        box(side * 0.916, 0.648 + (i % 2) * 0.079, i * 0.124 - 0.85, 0.024, 0.077, 0.124, dark);
  }
  const geometry = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.36 }),
  );
}

function roadLight(optics: THREE.Mesh) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec3 leftBeam, rightBeam;
      varying vec3 leftOrigin, rightOrigin;
      varying vec2 ground;
      void main(){
        leftOrigin = leftBeam;
        rightOrigin = rightBeam;
        ground = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 leftOrigin, rightOrigin;
      varying vec2 ground;
      float cone(vec3 lamp, float z){
        float distanceFromLamp = z - lamp.y;
        float along = clamp(distanceFromLamp*.17,0.,1.);
        float fade = 1.-smoothstep(.0,.56+along*1.35,abs(ground.x-lamp.x));
        return lamp.z * fade * smoothstep(-.05,.7,distanceFromLamp) * (1.-along);
      }
      void main(){
        float z=ground.y+3.;
        float shade = 1.-smoothstep(.72,1.15,length(pow(abs(vec2(ground.x/1.26,z/2.5)),vec2(2.))));
        float beam=max(cone(leftOrigin,z),cone(rightOrigin,z));
        gl_FragColor = vec4(vec3(.74,.87,1.)*beam, max(shade*.68,beam*.36));
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 11), mat);
  writeStreetBeams(mesh.geometry, optics);
  mesh.name = "traffic-shadow";
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.039, -3);
  return mesh;
}

export function streetCar(root: THREE.Group, key: Civilian | "police") {
  const model = new THREE.Group();
  model.name = "street-car";
  const optics = vehicleOptics(key);
  model.add(root, optics, roadLight(optics));
  if (key !== "police") {
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !node.geometry.attributes.color) return;
      // Preserve the artist's paint and wheel colours. Cool the grey window
      // panes and smooth shallow facets without softening the panel seams.
      const geo = toCreasedNormals(node.geometry, 0.62);
      const colors = geo.attributes.color;
      const tint = new THREE.Color();
      for (let i = 0; i < colors.count; i++) {
        tint.fromBufferAttribute(colors, i);
        if (tint.getHex() === 0x353535) colors.setXYZ(i, 0.009, 0.023, 0.042);
      }
      if (node.geometry !== geo) node.geometry.dispose();
      node.geometry = geo;
      node.material.roughness = 0.425;
      node.material.metalness = 0.12;
    });
    model.add(detail(key));
  }
  return model;
}
