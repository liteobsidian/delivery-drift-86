import * as THREE from "three";

// R: aggregate and tar seams, G: pooled water, B: variation in the surface normal.
// All octaves wrap so the fine texture is independent of the city atlas resolution.
function asphaltTile() {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  let seed = 375;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const octave = (n: number) => {
    const field = Float32Array.from({ length: n * n }, random);
    return (x: number, y: number) => {
      const u = (x * n) / size,
        v = (y * n) / size;
      const i = Math.floor(u),
        j = Math.floor(v);
      const s = u - i,
        t = v - j;
      const row = (a: number) => field[a * n + i] * (1 - s) + field[a * n + ((i + 1) % n)] * s;
      return row(j) * (1 - t) + row((j + 1) % n) * t;
    };
  };
  const broad = octave(5),
    mid = octave(17),
    grain = octave(94),
    chip = octave(225);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const stone = chip(x, y) * 0.34 + grain(x, y) * 0.22 + random() * 0.44;
      data[i] = Math.min(255, Math.max(12, 128 + (stone - 0.5) * 282 + (mid(x, y) - 0.5) * 64));
      data[i + 1] = 255 * (0.54 * broad(x, y) + 0.29 * mid(x, y) + 0.17 * grain(x, y));
      data[i + 2] = random() * 255;
      data[i + 3] = 255;
    }
  for (let k = 0; k < 13; k++) {
    let x = random() * size,
      y = random() * size,
      angle = random() * 6;
    for (let i = 0; i < 85; i++) {
      angle += (random() - 0.5) * 0.8;
      x += Math.sin(angle);
      y += Math.cos(angle);
      const p = ((Math.floor(y) & 511) * size + (Math.floor(x) & 511)) * 4;
      data[p] *= 0.36;
      data[p + 1] *= 0.5;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export const REFLECTED = 1;

export class Pavement {
  private readonly tile = asphaltTile();
  private readonly mirror = new THREE.PerspectiveCamera();
  private readonly reflection = new THREE.WebGLRenderTarget(480, 270);
  private readonly projection = new THREE.Matrix4();
  private readonly lastPosition = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly driver = new THREE.Vector4();
  private readonly lighting = new THREE.Vector3();

  install(material: THREE.MeshStandardMaterial) {
    material.customProgramCacheKey = () => "city-pavement-1";
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        aggregate: { value: this.tile },
        streetView: { value: this.reflection.texture },
        mirrorVP: { value: this.projection },
        driver: { value: this.driver },
        lamps: { value: this.lighting },
      });
      shader.vertexShader =
        "varying vec3 street;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          "#include <project_vertex>\n street = (modelMatrix * vec4(transformed, 1.)).xyz;",
        );
      shader.fragmentShader =
        `
        varying vec3 street;
        uniform sampler2D aggregate, streetView;
        uniform mat4 mirrorVP;
        uniform vec4 driver;
        uniform vec3 lamps;
      ` +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        #include <map_fragment>
        vec3 grit = texture2D(aggregate, street.xz / 8.).rgb;
        vec3 wear = texture2D(aggregate, mat2(.8,.6,-.6,.8) * street.xz / 23.).rgb;
        float paved = smoothstep(.56, .96, diffuseColor.a);
        diffuseColor.a = 1.;
        float water = paved * smoothstep(.47, .67, mix(grit.g, wear.g, .64));
        float textureLight = max(.13, 1. + 2.45 * (grit.r - .5) + 1.15 * (wear.r - .5) + .65 * (wear.g - .5));
        diffuseColor.rgb *= textureLight * (.86 - .34 * water);
      `,
          )
          .replace(
            "#include <opaque_fragment>",
            `
        vec4 reflected = mirrorVP * vec4(street, 1.);
        vec2 st = reflected.xy / max(.001, reflected.w) * .5 + .5;
        float wet = paved * mix(.13, .36, lamps.x) + water * .52;
        float dist = length(vViewPosition);
        vec2 ripple = vec2(grit.r-.5, grit.b-.5) * vec2(.022,.14) + (wear.r-.5) * vec2(.008,.045);
        st += ripple * (1.2 - water);
        vec3 city = texture2D(streetView, clamp(st,.002,.998)).rgb;
        float grazing = 1. - abs(normalize(cameraPosition - street).y);
        float attenuation = (1.-smoothstep(38.,95.,dist)) * (1.-smoothstep(.15,1.3,street.y));
        outgoingLight += city * wet * (.06 + .62 * grazing * grazing) * attenuation * (.4 + grit.r);
        vec2 delta = street.xz - driver.xy;
        float along = dot(delta,driver.zw);
        float across = abs(dot(delta,vec2(driver.w,-driver.z)));
        float beam = smoothstep(1.6,4.,along)*(1.-smoothstep(6.,25.,along)) *
          (1.-smoothstep(.05,1.+.23*max(0.,along),abs(across-.68)));
        float rear = exp(-.52 * abs(along+2.35) - 2.5 * abs(across-.62)) * (1.-smoothstep(-2.,-1.,along));
        outgoingLight += textureLight * (vec3(.11,.145,.16) * beam * lamps.x +
          rear * (vec3(.38,.008,.003) * (.17 + lamps.y) + vec3(.005,.45,.95) * lamps.z));
        #include <opaque_fragment>
      `,
          );
    };
  }

  night = false;
  private refresh = 0;
  private readonly coarse = window.matchMedia("(pointer: coarse)").matches;

  // Render only the skyline, buildings, foliage and street furniture. No recursive ground pass.
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    car: THREE.Group,
    brake: boolean,
    boost: number,
  ) {
    const mirror = this.mirror;
    const yaw = car.rotation.y;
    this.driver.set(car.position.x, car.position.z, -Math.sin(yaw), -Math.cos(yaw));
    this.lighting.set(this.night ? 1 : 0.12, brake ? 1 : 0, boost);
    // Keep the projection paired with its image when reusing the last mobile reflection.
    if (this.coarse && this.refresh++ % 2 && this.lastPosition.distanceToSquared(camera.position) < 9) return;
    mirror.layers.set(REFLECTED);
    mirror.position.copy(camera.position);
    mirror.position.y *= -1;
    camera.getWorldDirection(this.direction);
    this.direction.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirror.up.set(-mirror.up.x, mirror.up.y, -mirror.up.z);
    mirror.lookAt(this.direction.add(mirror.position));
    this.lastPosition.copy(camera.position);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.updateMatrixWorld();
    this.projection.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.reflection);
    renderer.render(scene, mirror);
    renderer.setRenderTarget(previous);
  }

  dispose() {
    this.tile.dispose();
    this.reflection.dispose();
  }
}
