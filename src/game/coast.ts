import * as THREE from "three";

// Curved midrib with cut-out pinnae. The same geometry is reused across the boulevard.
export function frond() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 512;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#999552";
  g.fillRect(61, 14, 6, 498);
  for (let i = 0; i < 37; i++)
    for (const side of [-1, 1]) {
      const y = 52 + 11 * i + 3 * side;
      const spread = side * (15 + 42 * Math.sin((Math.PI * (i + 3)) / 42));
      const dx = Math.cos(i * 13.9 + side) * 4;
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + spread * 0.71, y - 20, 64 + spread + dx, y - 44 + dx);
      g.quadraticCurveTo(64 + spread * 0.7, y - 31, 64, y - 9);
      g.fillStyle = ["#709438", "#90a348", "#507539", "#8ca447", "#648749"][i % 5];
      g.fill();
    }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(1, 1, 2, 5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5,
      x = pos.getX(i);
    pos.setXYZ(i, t, t * 1.35 - t * t * 1.45 - Math.abs(x) * 0.13, x * 0.37);
  }
  geo.computeVertexNormals();
  return {
    geo,
    material: new THREE.MeshLambertMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide, emissive: 0x101803 }),
  };
}

// Three ridgelines at different radii produce parallax as the camera climbs.
export function caucasus(night: { value: number }) {
  const geo = new THREE.BufferGeometry();
  const points: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const haze = new THREE.Color(0xe4c6ad);
  const light = new THREE.Color(0xffdfbd);
  const color = new THREE.Color();
  for (let layer = 0; layer < 3; layer++) {
    const tint = new THREE.Color([0x75849a, 0x405e6c, 0x234649][layer]);
    const steps = 376;
    const elevation = (a: number) => {
      const ridge = Math.max(0, Math.sin(a + 0.47) * 0.76 + 0.29);
      const noise =
        Math.sin(a * 9 + layer) * 0.15 +
        Math.sin(a * 21 + layer * 11) * 0.082 +
        Math.sin(a * 52) * 0.042 +
        Math.sin(a * 118 + layer) * 0.019;
      return 12 + ridge * (144 - layer * 35) * (1 + noise);
    };
    for (let i = 0; i <= steps; i++) {
      const a = -0.77 + (i * 4.29) / steps;
      const h = elevation(a);
      const slope = (elevation(a + 0.01) - elevation(a - 0.01)) * 0.085;
      for (let row = 0; row < 5; row++) {
        const t = row / 4,
          r = 724 - layer * 146 - 55 * (1 - t);
        const b = a + (1 - t) * Math.sin(a * 26 + layer) * 0.031;
        points.push(Math.cos(b) * r, -21 + (h + 21) * t, Math.sin(b) * r);
        color.copy(tint).lerp(haze, Math.min(0.95, 0.48 - 0.166 * layer + 0.41 * (1 - t)));
        color.lerp(light, Math.max(0, Math.min(0.36, slope * 0.27)) * t);
        colors.push(color.r, color.g, color.b);
        if (row && i) {
          const j = points.length / 3 - 1;
          indices.push(j - 6, j - 5, j, j - 6, j, j - 1);
        }
      }
    }
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    shader.fragmentShader =
      "uniform float night;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
     outgoingLight=mix(outgoingLight,outgoingLight*vec3(.024,.043,.109),night);
     #include <opaque_fragment>
   `,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "caucasus";
  return mesh;
}
