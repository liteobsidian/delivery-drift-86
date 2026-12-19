import * as THREE from "three";

// A lens can contain several LEDs. Ring lights have individual reflector bowls.
// Coordinates describe the glass, which is larger than the luminous elements.
export type Lens = [x: number, y: number, depth: number, width: number, height: number, slope?: number, ring?: boolean];
export interface Pane {
  x: number; y: number; z: number;
  rx: number; ry: number; slope: number; round: boolean;
}

export function lensPanes(lights: Lens[], side: number, end: number, center: number): Pane[] {
  const circles = lights.every(l => l[6]);
  const panes = circles ? lights : [lights[0]];
  return panes.map(([x, y, depth, width, height, slope = 0]) => {
    if (!circles) {
      const low = Math.min(...lights.map(l => l[0] - l[3] / 2));
      const high = Math.max(...lights.map(l => l[0] + l[3] / 2));
      const bottom = Math.min(...lights.map(l => l[1] - l[4] / 2));
      const top = Math.max(...lights.map(l => l[1] + l[4] / 2));
      const mid = (low + high) / 2;
      depth += (x - mid) * slope;
      x = mid;
      y = (bottom + top) / 2;
      width = high - low;
      height = top - bottom;
    }
    return {
      x: center + side * x, y, z: end * depth, slope: -end * side * slope, round: circles,
      rx: width / 2 + (circles ? .012 : .022), ry: Math.max(.048, height / 2 + (circles ? .012 : .029)),
    };
  });
}

export interface GlassMotion {
  panes: Pane[];
  delta: THREE.Vector3;
  broken: boolean;
}

// Use the mount displacement over the whole lens. Blend into the surrounding
// metal at the seal. On fracture the old atlas and lens cap fold into the
// socket, behind the new reflector. No triangle splitting on a dense car mesh.
export function fitGlass(p: THREE.Vector3, rest: THREE.Vector3, motions: GlassMotion[]) {
  for (const { panes, delta, broken } of motions) for (const pane of panes) {
    const dx = rest.x - pane.x, dy = rest.y - pane.y;
    if (Math.abs(dx) > pane.rx + .095 || Math.abs(dy) > pane.ry + .075) continue;
    const dz = rest.z - pane.z - pane.slope * dx;
    if (Math.abs(dz) > .17) continue;
    const distance = pane.round ? Math.hypot(dx / pane.rx, dy / pane.ry)
      : Math.max(Math.abs(dx) / pane.rx, Math.abs(dy) / pane.ry);
    const seal = (1 - THREE.MathUtils.smoothstep(distance, 1.05, 1.62))
      * (1 - THREE.MathUtils.smoothstep(Math.abs(dz), .075, .17));
    if (seal <= 0) continue;
    const recess = broken ? Math.sign(pane.z) * (.068 + Math.max(0, dz * Math.sign(pane.z)))
      * (1 - THREE.MathUtils.smoothstep(distance, .76, 1.02)) : 0;
    p.x += (rest.x + delta.x - p.x) * seal;
    p.y += (rest.y + delta.y - p.y) * seal;
    p.z += (rest.z + delta.z - recess - p.z) * seal;
    return;
  }
}

// One small mesh per shattered cluster. The ragged border, jagged remains
// of the cover, metal reflector facets and empty bulb socket have real depth.
export function shatteredLens(panes: Pane[], index: number) {
  const vertices: number[] = [], colors: number[] = [];
  const color = new THREE.Color();
  type Point = [number, number, number];
  function triangle(a: Point, b: Point, c: Point, tint: number) {
    vertices.push(...a, ...b, ...c);
    color.setHex(tint);
    for (let j = 0; j < 3; j++) colors.push(color.r, color.g, color.b);
  }
  let seed = 127 + index * 7919 + Math.round(panes[0].rx * 1e4);
  const noise = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  for (const { x, y, z, rx, ry, slope, round } of panes) {
    const point = (u: number, v: number, depth: number): Point =>
      [x + u * rx, y + v * ry, z + slope * u * rx + Math.sign(z) * depth];
    const lip = (a: number) => round ? a : Math.sign(a) * Math.pow(Math.abs(a), .47);
    const rings = Array.from({ length: 28 }, (_, i) => {
      const angle = 2 * Math.PI * (i + noise() * .64) / 28;
      const u = lip(Math.cos(angle)), v = lip(Math.sin(angle));
      const jag = .36 + .57 * noise();
      const depth = .004 + noise() * .027;
      return [
        point(u, v, .004), point(u * .94, v * .94, .012),
        point(u * jag + .032, v * jag - .061, .016 + depth),
        point(u * .88, v * .88, .005), point(u * .55 + .07, v * .57 - .13, -.009 - depth),
        point(u * .14 + .14, v * .21 - .12, -.014),
      ];
    });
    const rim = index < 2 ? [0x718496, 0x455665, 0xc3e6ee, 0xa2b4c6] : [0x820e13, 0xe42f26, 0x560c13, 0xac1812];
    for (const [i, a] of rings.entries()) {
      const b = rings[(i + 1) % rings.length];
      const band = (j: number, k: number, c: number, other = c) => {
        triangle(a[j], b[j], a[k], c);
        triangle(b[j], b[k], a[k], other);
      };
      band(0, 1, 0x171b23);
      band(1, 3, 0x080c14);
      const bright = noise();
      band(3, 4, bright < .72 ? 0x1b2532 : 0x6c7881, bright < .91 ? 0x111921 : 0x9caab5);
      band(4, 5, noise() < .92 ? 0x121921 : 0x4e5e6a, 0x1c2227);
      triangle(a[5], b[5], point(.14, -.12, -.024), 0x06090c);
      // Remnants range from a hairline silver bevel to large splinters.
      if (noise() > .31) {
        triangle(a[1], b[1], a[2], rim[Math.floor(noise() * rim.length)]);
        if (noise() > .72) triangle(a[2], b[1], b[2], rim[(i + 1) % 4]);
        const chip: Point = [a[2][0] * .92 + b[1][0] * .08, a[2][1] * .92 + b[1][1] * .08,
          a[2][2] * .92 + b[1][2] * .08 + Math.sign(z) * .002];
        triangle(a[1], chip, a[2], index < 2 ? 0xe5faff : 0xff7862);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: .36, metalness: .3,
  }));
  mesh.name = "shattered-lens-" + index;
  mesh.userData.ownCarGeometry = true;
  return mesh;
}
