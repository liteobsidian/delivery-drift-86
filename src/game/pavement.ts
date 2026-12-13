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
  private readonly driverHeight = { value: 0 };
  private readonly driver = new THREE.Vector4();
  private readonly lighting = new THREE.Vector3();

  private wetAreas?: THREE.CanvasTexture;

  // Paint grip zones in the ground UVs so wet asphalt follows the actual deck triangles.
  paintWetAreas(patches: readonly { x: number; z: number; r: number }[], extent: number) {
    const mask = document.createElement("canvas");
    mask.width = mask.height = 768;
    const g = mask.getContext("2d")!;
    g.translate(384, 384);
    g.scale(768 / extent, 768 / extent);
    for (const { x, z, r } of patches) {
      const water = g.createRadialGradient(x, z, r * 0.38, x, z, r * 1.14);
      water.addColorStop(0, "#fff");
      water.addColorStop(0.52, "#fff9");
      water.addColorStop(1, "#fff0");
      g.fillStyle = water;
      g.fillRect(x - 2 * r, z - 2 * r, r * 4, r * 4);
    }
    this.wetAreas = new THREE.CanvasTexture(mask);
  }

  install(material: THREE.MeshStandardMaterial) {
    material.customProgramCacheKey = () => "city-pavement-2";
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        wetAreas: { value: this.wetAreas },
        aggregate: { value: this.tile },
        streetView: { value: this.reflection.texture },
        mirrorVP: { value: this.projection },
        driver: { value: this.driver },
        driverHeight: this.driverHeight,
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
        uniform sampler2D aggregate, streetView, wetAreas;
        uniform mat4 mirrorVP;
        uniform vec4 driver;
        uniform vec3 lamps;
        uniform float driverHeight;
      ` +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        #include <map_fragment>
        vec3 grit = texture2D(aggregate, street.xz / 4.65).rgb;
        vec3 wear = texture2D(aggregate, mat2(.8,.6,-.6,.8) * street.xz / 19.).rgb;
        vec3 mineral = texture2D(aggregate, street.xz * .65).rgb;
        float paved = smoothstep(.56, .96, diffuseColor.a);
        diffuseColor.a = 1.;
        float pool = mix(grit.g, wear.g, .67) + .032*(mineral.b-.5);
        float water = paved * smoothstep(.50, .61, pool) * (1.-.72*smoothstep(.04,.31,street.y));
        float patchMask=texture2D(wetAreas,vMapUv).a;
        water=max(water,smoothstep(.35,.76,patchMask + (pool-.5)*1.5));
        float textureLight = clamp(1. + 1.12*(grit.r-.5) + .48*(wear.r-.5) + .91*(mineral.r-.5),.35,1.55);
        vec3 base = diffuseColor.rgb;
        vec3 tar = mix(base,vec3(dot(base,vec3(.299,.587,.114))),.55) * vec3(.34,.405,.492);
        diffuseColor.rgb = mix(base,tar,paved) * textureLight * (1.-.27*water);
      `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, .62 - .31*water + .13*(grit.g-.5),paved);
          `,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `
          #include <normal_fragment_maps>
          vec2 offset = (grit.rb-.5)*.24 + (wear.gr-.5)*.06 + (mineral.br-.5)*.15;
          normal = normalize(normal + mat3(viewMatrix)*vec3(offset.x, 0., offset.y)*paved*(1.-.92*water));
          `,
          )
          .replace(
            "#include <opaque_fragment>",
            `
        vec4 reflected = mirrorVP * vec4(street, 1.);
        vec2 st = reflected.xy / max(.001, reflected.w) * .5 + .5;
        float wet = paved * mix(.083, .32, lamps.x) + water * .64;
        float dist = length(vViewPosition);
        vec2 ripple = vec2(grit.r-.5, grit.b-.5) * vec2(.013,.083) + (wear.r-.5) * vec2(.006,.026);
        st += ripple * (1.27 - water);
        vec3 city = texture2D(streetView, clamp(st,.002,.998)).rgb;
        float grazing = 1. - abs(normalize(cameraPosition - street).y);
        float attenuation = 1.-smoothstep(38.,95.,dist);
        vec3 sky = mix(vec3(.48,.53,.62),vec3(.053,.102,.22),lamps.x);
        city = mix(city,sky,smoothstep(.15,1.3,street.y));
        outgoingLight += city * wet * (.035 + .68 * grazing * grazing) * attenuation * (.68 + grit.r*.62);
        vec2 delta = street.xz - driver.xy;
        float along = dot(delta,driver.zw);
        float across = abs(dot(delta,vec2(driver.w,-driver.z)));
        float beam = smoothstep(1.6,4.,along)*(1.-smoothstep(6.,25.,along)) *
          (1.-smoothstep(.05,1.+.23*max(0.,along),abs(across-.68)));
        float rear = exp(-.52 * abs(along+2.35) - 2.5 * abs(across-.62)) * (1.-smoothstep(-2.,-1.,along));
        outgoingLight += textureLight * (vec3(.11,.145,.16) * beam * lamps.x +
          rear * (vec3(.38,.008,.003) * (.17 + lamps.y) + vec3(.005,.45,.95) * lamps.z));
        // The soft footprint and cast shadow stay aligned on banked bridge spans.
        float lift = clamp(1.-abs(street.y-driverHeight)*.84,0.,1.);
        vec2 rim = max(vec2(across,abs(along))-vec2(.81,1.92),0.);
        float ao = exp(-dot(rim,rim)*6.);
        vec2 shiftToSun = delta + vec2(.93,-.59);
        vec2 rearward = abs(vec2(dot(shiftToSun,driver.zw),dot(shiftToSun,vec2(driver.w,-driver.z))));
        float shadow = 1.-smoothstep(-.02,.47,max(rearward.x-1.82,rearward.y-.89));
        outgoingLight *= (1.-.82*ao*lift)*(1.-.48*shadow*lift*(1.-lamps.x));
        #include <opaque_fragment>
      `,
          );
    };
  }

  readonly tide = { value: 0 };

  // The waterfront uses the same reflected city pass as the roadway.
  water(color: string) {
    const material = new THREE.MeshBasicMaterial({ color });
    material.customProgramCacheKey = () => "harbour-water";
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        tide: this.tide,
        projection: { value: this.projection },
        ripples: { value: this.tile },
        cityMirror: { value: this.reflection.texture },
        lamps: { value: this.lighting },
      });
      shader.vertexShader =
        "varying vec3 sea;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          `
        #include <project_vertex>
        sea=(modelMatrix*vec4(transformed,1.)).xyz;
      `,
        );
      shader.fragmentShader =
        `
        varying vec3 sea;
        uniform mat4 projection;
        uniform float tide;
        uniform sampler2D ripples,cityMirror;
        uniform vec3 lamps;
      ` +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        vec2 uv=sea.xz*vec2(.064,.19);
        vec2 swell=texture2D(ripples,uv+vec2(.024,.041)*tide).gr-.5;
        vec2 wave=texture2D(ripples,uv.yx*.64-vec2(.051,.017)*tide).gr-.5;
        vec3 n=normalize(vec3((wave.x+swell.y)*.36,1.,(swell.x+wave.y)*.46));
        vec3 eye=normalize(cameraPosition-sea);
        float fresnel=pow(1.-clamp(dot(n,eye),0.,1.),3.);
        vec4 mirror=projection*vec4(sea,1.);
        vec2 st=mirror.xy/max(.001,mirror.w)*.5+.5+n.xz*vec2(.115,.59);
        vec3 sky=texture2D(cityMirror,clamp(st,.002,.998)).rgb;
        float spark=pow(max(0.,dot(n,normalize(eye+normalize(vec3(1.,.32,-.38))))),315.);
        outgoingLight=mix(outgoingLight*(1.12-lamps.x*.81)*(1.+swell.x),sky,.24+.69*fresnel)
          +spark*mix(vec3(2.6,1.74,1.),vec3(.15,.23,.47),lamps.x);
        #include <opaque_fragment>
      `,
        );
    };
    return material;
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
    this.driverHeight.value = car.position.y;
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
    this.wetAreas?.dispose();
    this.tile.dispose();
    this.reflection.dispose();
  }
}
