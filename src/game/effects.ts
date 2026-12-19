import * as THREE from "three";
import { Trails } from "./trails";
import { lightTexture } from "./lighting";

interface Particle {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  grow: number;
}

const SMOKE = 70;
const FLASH = 10;

/** Pooled billboard particles: tire smoke, splashes, hit flashes. Zero allocation in the loop. */
export class Effects {
  readonly group = new THREE.Group();
  readonly trails = new Trails();
  private sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({
    color:0xffbb4a,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,
  }),80);
  private shards = Array.from({length:80},()=>({p:new THREE.Vector3(),v:new THREE.Vector3(),life:0}));
  private sparkIndex = 0;
  private readonly chips = Array.from({ length: 48 }, () => ({
    p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, spin: 0, floor: 0, size: 0, rear: false,
  }));
  private chipIndex = 0;
  private glass = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1),
    new THREE.MeshStandardMaterial({ roughness: .12, metalness: .22 }), this.chips.length);
  private chipColor = new THREE.Color();
  private streak = new THREE.Object3D();
  private flare = lightTexture();
  private smoke: Particle[] = [];
  private smokeTex: THREE.Texture;
  private flash: Particle[] = [];
  private si = 0;
  private fi = 0;

  constructor() {
    this.sparks.frustumCulled=false;
    this.sparks.count=0;
    this.glass.count = 0;
    this.glass.frustumCulled = false;
    this.glass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.trails.group, this.sparks, this.glass);
    this.smokeTex = makeSmokeTexture();
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < SMOKE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.smokeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.NormalBlending,
        color: 0xcccccc,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.smoke.push({ mesh, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, grow: 1 });
    }
    const fgeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < FLASH; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffcc66,
        map: this.flare,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(fgeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.flash.push({ mesh, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, grow: 1 });
    }
  }

  reset() {
    this.trails.reset();
    for(const pool of [this.flash,this.smoke]) for(const p of pool) {
      p.life=0;
      p.mesh.visible=false;
    }
    for (const chip of this.chips) chip.life = 0;
    this.glass.count = 0;
    for(const p of this.shards) p.life=0;
    this.sparks.count=0;
  }

  breakLens(at: THREE.Vector3, rear: boolean, floor: number, velocity: THREE.Vector3) {
    for (let i = 0; i < 13; i++) {
      const chip = this.chips[this.chipIndex++ % this.chips.length];
      chip.p.copy(at);
      chip.v.set((Math.random() - .5) * 8, .75 + Math.random() * 3, (Math.random() - .5) * 8);
      chip.v.addScaledVector(velocity, .35);
      chip.life = .8 + Math.random() * .65;
      chip.spin = Math.random() * 30 + 9;
      chip.size = .018 + Math.random() * .035;
      chip.rear = rear && i % 4 !== 0;
      chip.floor = floor + .012;
    }
  }

  private updateGlass(dt: number) {
    let count = 0;
    for (const chip of this.chips) {
      if (chip.life <= 0) continue;
      chip.life -= dt;
      chip.v.y -= 9.81 * dt;
      chip.p.addScaledVector(chip.v, dt);
      if (chip.p.y < chip.floor) {
        chip.p.y = chip.floor;
        chip.v.y *= -.32;
        chip.v.multiplyScalar(.63);
        chip.spin *= .6;
      }
      const angle = chip.life * chip.spin;
      const size = chip.size * THREE.MathUtils.clamp(chip.life * 5, 0, 1);
      this.streak.position.copy(chip.p);
      this.streak.rotation.set(angle, angle * .7, angle * 1.2);
      this.streak.scale.set(size, size * .2, size * 1.7);
      this.streak.updateMatrix();
      this.glass.setMatrixAt(count, this.streak.matrix);
      this.glass.setColorAt(count++, this.chipColor.setHex(chip.rear ? 0xdf201d : 0xbfe9ff));
    }
    this.glass.count = count;
    if (count) {
      this.glass.instanceMatrix.needsUpdate = true;
      this.glass.instanceColor!.needsUpdate = true;
    }
  }

  impact(x:number,y:number,z:number,strength:number) {
    for(let i=0;i<Math.min(38,5+strength*2);i++) {
      const spark=this.shards[this.sparkIndex++%this.shards.length];
      spark.p.set(x,y,z);
      spark.life=.18+Math.random()*.54;
      spark.v.set((Math.random()-.5)*17,Math.random()*6,(Math.random()-.5)*17);
    }
    this.spawnFlash(x,z,0xff9838,y);
  }

  spawnSmoke(x: number, z: number, strong: boolean, elevation=0, engine=false): void {
    const p = this.smoke[this.si];
    this.si = (this.si + 1) % SMOKE;
    p.mesh.visible = true;
    p.mesh.position.set(x,elevation+.32,z);
    (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(engine ? 0x484350 : strong ? 0xe9efff : 0xb5c6e4);
    const s = strong ? 1.4 : 0.9;
    p.mesh.scale.set(s, s, 1);
    p.life = p.maxLife = strong ? 1.48 : 1.08;
    p.vx = (Math.random() - 0.5) * 2;
    p.vz = (Math.random() - 0.5) * 2;
    p.vy = 1.2 + Math.random();
    p.grow = strong ? 3.55 : 2.7;
  }

  spawnSplash(x: number, z: number): void {
    for (let k = 0; k < 5; k++) {
      const p = this.smoke[this.si];
      this.si = (this.si + 1) % SMOKE;
      p.mesh.visible = true;
      p.mesh.position.set(x, 0.25, z);
      p.mesh.scale.set(0.7, 0.7, 1);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(0x77aadd);
      p.life = p.maxLife = 0.5;
      p.vx = (Math.random() - 0.5) * 6;
      p.vz = (Math.random() - 0.5) * 6;
      p.vy = 2.5 + Math.random() * 2;
      p.grow = 1.4;
    }
  }

  spawnFlash(x: number, z: number, color = 0xffcc66, y=.9): void {
    const p = this.flash[this.fi];
    this.fi = (this.fi + 1) % FLASH;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.set(2.5, 2.5, 1);
    const mat = p.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    p.life = p.maxLife = 0.28;
    p.grow = 6;
  }

  update(dt: number, camQuat: THREE.Quaternion): void {
    this.updateGlass(dt);
    let index=0;
    for(const spark of this.shards) {
      if(spark.life<=0) continue;
      spark.life-=dt;
      spark.v.y-=17*dt;
      spark.p.addScaledVector(spark.v,dt);
      if(spark.p.y<.03) {
        spark.p.y=.03;
        spark.v.y=Math.abs(spark.v.y)*.48;
      }
      this.streak.position.copy(spark.p);
      this.streak.lookAt(spark.p.x+spark.v.x,spark.p.y+spark.v.y,spark.p.z+spark.v.z);
      this.streak.scale.set(.026,.026,.55*Math.max(0,spark.life));
      this.streak.updateMatrix();
      this.sparks.setMatrixAt(index++,this.streak.matrix);
    }
    this.sparks.count=index;
    if(index) this.sparks.instanceMatrix.needsUpdate=true;
    for (const p of this.smoke) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.position.y += p.vy * dt * (1 - t);
      const s = p.mesh.scale.x + p.grow * dt;
      p.mesh.scale.set(s, s, 1);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * .68;
      p.mesh.quaternion.copy(camQuat);
    }
    for (const p of this.flash) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      const s = p.mesh.scale.x + p.grow * dt;
      p.mesh.scale.set(s, s, 1);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.8;
      p.mesh.quaternion.copy(camQuat);
    }
  }

  dispose(): void {
    this.flare.dispose();
    this.sparks.dispose();
    this.glass.dispose();
    this.smokeTex.dispose();
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | undefined;
      mat?.dispose();
    });
  }
}

function makeSmokeTexture(): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  for(let i=0;i<95;i++) {
    const angle=i*2.4, r=37*Math.sqrt(i/95);
    const x=64+Math.cos(angle)*r, y=64+Math.sin(angle)*r;
    const grad=g.createRadialGradient(x,y,0,x,y,11+Math.random()*16);
    grad.addColorStop(0,"rgba(245,248,255,.39)");
    grad.addColorStop(1,"rgba(198,217,243,0)");
    g.fillStyle=grad;
    g.fillRect(x-28,y-28,56,56);
  }
  return new THREE.CanvasTexture(cv);
}
