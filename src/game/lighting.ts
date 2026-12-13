import * as THREE from "three";
import { REFLECTED } from "./pavement";

export function lightTexture() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const g = tile.getContext("2d")!;
  const halo = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [stop, alpha] of [
    [0, 1],
    [0.08, 0.82],
    [0.24, 0.39],
    [0.52, 0.11],
    [1, 0],
  ]) {
    halo.addColorStop(stop, `rgba(255,255,255,${alpha})`);
  }
  g.fillStyle = halo;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(tile);
}

// Share the live lamp transforms. A broken fixture loses both its halo and its light pool.
export function lampGlow(tips: THREE.InstancedMesh) {
  const group = new THREE.Group();
  group.name = "street-glow";
  const map = lightTexture();
  for (const overhead of [true, false]) {
    const material = new THREE.MeshBasicMaterial({
      map,
      color: overhead ? 0xffb875 : 0xff9a47,
      blending: THREE.AdditiveBlending,
      opacity: overhead ? 0.83 : 0.48,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    material.customProgramCacheKey = () => "lamp-" + overhead;
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `
        vec4 anchor = instanceMatrix[3];
        float size = length(instanceMatrix[0].xyz);
        vec4 mvPosition = ${
          overhead
            ? "modelViewMatrix * anchor + vec4(transformed.xy * 5. * size, 0., 0.)"
            : "modelViewMatrix * vec4(anchor.x + transformed.x*19.*size, .18, anchor.z + transformed.y*19.*size, 1.)"
        };
        gl_Position = projectionMatrix * mvPosition;
      `,
      );
    };
    material.side = THREE.DoubleSide;
    material.forceSinglePass = true;
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, tips.count);
    mesh.instanceMatrix = tips.instanceMatrix;
    mesh.frustumCulled = false;
    if (overhead) mesh.layers.enable(REFLECTED);
    group.add(mesh);
  }
  return group;
}

export function paintSky(dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>) {
  const night = { value: 0 };
  dome.material.onBeforeCompile = (shader) => {
    shader.uniforms.afterDark = night;
    shader.vertexShader =
      "varying vec3 ray;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      ray = position - cameraPosition;
    `,
      );
    shader.fragmentShader =
      `
      varying vec3 ray;
      uniform float afterDark;
      float cloudHash(vec2 p) {
        vec3 u = fract(p.xyx*vec3(.1031,.103,.0973));
        u += dot(u,u.yzx+33.33);
        return fract((u.x+u.y)*u.z);
      }
      float cloud(vec2 p) {
        vec2 i = floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(cloudHash(i),cloudHash(i+vec2(1.,0.)),f.x),
          mix(cloudHash(i+vec2(0.,1.)),cloudHash(i+1.),f.x),f.y);
      }
    ` +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      vec3 dir = normalize(ray);
      vec2 uv=dir.xz*1.6/max(.08,dir.y+.08);
      float noise=.55*cloud(uv)+.26*cloud(uv*2.35)+.13*cloud(uv*5.)+.06*cloud(uv*11.);
      float clouds=smoothstep(.43,.75,noise)*smoothstep(.015,.18,dir.y);
      float glow=length(dir-normalize(vec3(1.,.238,-.38)));
      outgoingLight = mix(outgoingLight,mix(vec3(1.,.89,.8),vec3(.063,.087,.162),afterDark),clouds*.65);
      outgoingLight += vec3(1.,.58,.27)*(1.-afterDark)*(.22/(.14+glow*glow*9.)+2.*(1.-smoothstep(.024,.028,glow)));
      #include <opaque_fragment>
    `,
      );
  };
  return night;
}

// Lightweight reflection probe for polished panels and glass, built once per renderer.
export function studioProbe(renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext("2d")!;
  const gradient = g.createLinearGradient(0, 0, 0, 256);
  for (const [t, color] of [
    [0, "#496d92"],
    [0.38, "#c0d8f6"],
    [0.52, "#fcd598"],
    [0.54, "#263343"],
    [1, "#191c27"],
  ] as const)
    gradient.addColorStop(t, color);
  g.fillStyle = gradient;
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 32; i++) {
    const y = 49 + Math.sin(i * 12.7) * 31;
    g.fillStyle = i % 3 ? "#253249" : "#485268";
    g.fillRect(i * 16, y, 14, 137 - y);
    g.fillStyle = i % 2 ? "#fcab68" : "#d6f6ff";
    for (let j = 0; j < 4; j++) g.fillRect(i * 16 + 1, y + 8 + j * 9, 12, 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromEquirectangular(map);
  generator.dispose();
  map.dispose();
  return target;
}
