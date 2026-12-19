import { contactDent, dentPanels, resetPanels, storedDamage } from "./vehicle/dents";
import { bumperRig, mountBumpers } from "./vehicle/bumpers";
import type { BodyState } from "./profile/model";
import { proceduralOptics, vehicleOptics } from "./vehicle/optics";
import * as THREE from "three";
import { TessellateModifier } from "three/examples/jsm/modifiers/TessellateModifier.js";
import type { CarSpec } from "./types";
import { COAST, type DriveCommand } from "./vehicle/drive-command";
import type { GateProbes } from "./missions/gates";
import type { ReplayPose } from "./race-replay";
import type { TrafficPlayerFootprint } from "./traffic";
import type { World } from "./world";
import type { LoadedModel } from "./assets";
import { driftSaturation, handbrakeGrip } from "./handling";
import { prepareCarLivery, prepareHeroLivery, setCarLiveryColor, setCarLiveryVisible, type PaintSurface } from "./car-livery";
import { prepareVehicleAppearance, setVehicleAppearance } from "./vehicle-materials";
import { FACTORY_LOOK, type VehicleLook } from "./vehicle-customization";

export interface CarStepResult {
  speed: number;
  drift: number; // lateral slip magnitude
  latG: number; // lateral acceleration (rollover stress source)
  onCobble: boolean;
  inPuddle: boolean;
  offRoad: boolean;
  impact: number; // building collision impact speed this step
  rolled: boolean; // rollover finished this step
  airborne: boolean;
  motion?: { from: GateProbes; to: GateProbes };
  landing: number; // vertical impact speed at touchdown (0 = none)
}

type CarTerrain = Pick<World, "collideBuildings" | "isOnRoad" | "isCobble" | "puddleAt" | "rampHeightAt" | "rampLaunchAt">
  & Partial<Pick<World, "surfaceHeightAt" | "shadowHeightAt" | "moveAgainstBuildings" | "guardrails">>;

const tmpF = new THREE.Vector3();
const tmpLat = new THREE.Vector3();

const CAR_DIMENSIONS: Record<string, { L: number; W: number }> = {
  hatch: { L: 4.15, W: 1.72 },
  coupe: { L: 4.5, W: 1.85 },
  low: { L: 4.4, W: 1.88 },
  sedan: { L: 4.7, W: 1.86 },
};
const detailedShells = new Map<string, THREE.BufferGeometry>();
interface BodyImpact { heading: number; x: number; z: number; amount: number }

export interface CarParts {
  glassMats: THREE.MeshStandardMaterial[];
  bumpers: THREE.Mesh[];
  rearWheel: THREE.Object3D | undefined;
  spoiler: THREE.Group;
}

export class Car {
  group = new THREE.Group();
  pos = new THREE.Vector3(0, 0, 40);
  vel = new THREE.Vector3();
  heading = Math.PI; // facing -z so W drives into -z (verify contract)
  spec: CarSpec;
  cargo = 100; // 0..100
  hp = 100; // car body condition 0..100 (persistent until repaired)
  gripPenalty = false;
  airY = 0;
  airV = 0;
  wrecked = false; // hp reached 0: no control, coasting wreck
  wheelLost = false;
  spoilerLost = false;
  bumperLost = false;
  onWheelLost: ((x: number, z: number) => void) | null = null;
  onPartLost: ((x: number, z: number, kind: "spoiler" | "bumper") => void) | null =
    null;
  private inFlight = false;
  private shadowY = 0;
  private yawRate = 0;
  private wallEpisode = false;
  readonly wheelSupports = [0, 0, 0, 0];
  private parts: CarParts | null = null;
  private flipT = -1; // >=0 while rolling over
  private flipDir = 1;
  private body: THREE.Group;
  private wheels: THREE.Mesh[] = [];
  private wheelPivots: THREE.Object3D[] = [];
  private heroModel: LoadedModel | null = null;
  private readonly heroBoundsCenter = new THREE.Vector3();
  private wheelSpin = 0;
  onLensBreak?: (at: THREE.Vector3, rear: boolean) => void;
  onImpact?: (x:number,y:number,z:number,strength:number) => void;
  private impactX = 0;
  private impactZ = 0;
  // Keep the contact rays so a late GLB can project them onto its own, often offset, bounds.
  private readonly impacts: BodyImpact[] = [];
  private shownImpacts = 0;
  private dive = 0;
  private rebound = 0;
  boosting = false;
  braking = false;
  private reflectiveBody?: THREE.Group;
  private lenses?: ReturnType<typeof vehicleOptics>;
  private smokeTimer = 0;
  private animT = 0;
  onSmoke: ((x: number, z: number, strong: boolean) => void) | null = null;
  private curbBump = 0;
  private lateralGripScale = 1;

  constructor(spec: CarSpec) {
    this.spec = spec;
    this.body = buildCarMesh(spec, this.wheels, this.wheelPivots, (p) => {
      this.parts = p;
    });
    this.group.add(this.body);
    this.syncMesh(0);
  }

  setSpec(spec: CarSpec, model = this.heroModel): void {
    const previousHero = this.heroModel;
    if (this.spec.glb !== spec.glb) this.impacts.length = 0;
    this.spec = spec;
    this.heroModel = model;
    if (model !== previousHero) {
      if (model) new THREE.Box3().setFromObject(model.root).getCenter(this.heroBoundsCenter);
      else this.heroBoundsCenter.set(0, 0, 0);
    }
    this.rebuildMesh(previousHero);
  }

  /** Attach/detach a detailed library body (used when assets finish loading). */
  setHeroModel(model: LoadedModel | null): void {
    if (model !== this.heroModel) this.setSpec(this.spec, model);
  }

  setLiveryColor(color?: number): void {
    this.spec = { ...this.spec, liveryColor: color };
    setCarLiveryColor(this.body, color);
    setVehicleAppearance(this.body, this.spec.vehicleLook ?? FACTORY_LOOK, color);
  }

  setVehicleLook(look: VehicleLook): void {
    this.spec = { ...this.spec, vehicleLook: look };
    setVehicleAppearance(this.body, look, this.spec.liveryColor);
  }

  /** Full visual reset — used after repairs too. */
  private rebuildMesh(previousHero = this.heroModel): void {
    this.group.remove(this.body);
    // hero (GLB) clones share geometry with the cached template — never dispose it
    disposeCarVisual(this.body, !!previousHero);
    this.reflectiveBody = this.lenses = undefined;
    this.wheels = [];
    this.wheelPivots = [];
    this.body = this.heroModel
      ? buildHeroMesh(this.spec, this.heroModel, this.wheels, this.wheelPivots, (p) => {
          this.parts = p;
        })
      : buildCarMesh(this.spec, this.wheels, this.wheelPivots, (p) => {
          this.parts = p;
        });
    applyUpgradeLooks(this.body, this.upgrades);
    this.group.add(this.body);
    if (this.heroModel && this.spec.glb === "vaz2107turbo") this.addRearPlate();
    for (const impact of this.impacts) this.deformBody(impact);
    this.shownImpacts = this.impacts.length;
    this.applyDamageLook();
    if (this.wheelLost) this.hideRearWheel();
  }

  private addRearPlate(): void {
    const cv = document.createElement("canvas");
    cv.width=256;cv.height=64;
    const g=cv.getContext("2d")!;
    g.fillStyle="#161923";
    g.fillRect(0,0,256,64);
    g.fillStyle="#e9e9dc";
    g.fillRect(4,4,248,56);
    g.fillStyle="#14161d";
    g.font="bold 46px sans-serif";
    g.fillText("А 086 ДД",10,48,176);
    g.fillRect(192,4,3,56);
    g.font="bold 30px sans-serif";
    g.fillText("23",206,35);
    g.font="bold 15px sans-serif";
    g.fillText("RUS",207,52);
    const plate = new THREE.CanvasTexture(cv);
    plate.colorSpace=THREE.SRGBColorSpace;
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(.53,.132,6,2),new THREE.MeshStandardMaterial({map:plate}));
    mesh.position.set(0,.587,2.045);
    mesh.userData.ownCarGeometry = true;
    mesh.material.addEventListener("dispose",()=>plate.dispose());
    this.body.add(mesh);
  }

  reflect(probe: THREE.Texture): void {
    if (this.reflectiveBody !== this.body) {
      this.reflectiveBody = this.body;
      this.lenses = this.body.getObjectByName("lens-glow") as typeof this.lenses;
      this.body.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue;
          m.envMap = probe;
          m.envMapIntensity = /glass|chrome/i.test(m.name) ? 1.4 : .54;
          if (/bodypaint|tinted_glass/i.test(m.name)) {
            m.roughness = .19;
            m.metalness = .32;
          }
          m.needsUpdate = true;
        }
      });
    }
    if (this.lenses) this.lenses.material.uniforms.braking.value = Number(this.braking);
  }

  /** current visual upgrade levels (livery/spoiler/underglow/wheels) */
  private upgrades: UpgradeLevels = { engine: 0, tires: 0, suspension: 0, turbo: 0 };

  setUpgrades(up: UpgradeLevels): void {
    this.upgrades = up;
    applyUpgradeLooks(this.body, up);
    if (this.spoilerLost && this.parts) this.parts.spoiler.visible = false;
  }

  repair(): number {
    this.impacts.length = 0;
    this.impactX = this.impactZ = 0;
    this.hp = 100;
    this.wheelLost = false;
    this.spoilerLost = false;
    this.bumperLost = false;
    this.wrecked = false;
    this.gripPenalty = false;
    this.rebuildMesh();
    return 0;
  }

  restoreBody(state: BodyState): void {
    const wear = storedDamage(state);
    if (this.hp === state.hp && this.wrecked === state.wrecked && this.wheelLost === state.wheelLost
      && this.spoilerLost === state.spoilerLost && this.bumperLost === state.bumperLost
      && (!wear || this.impacts.length)) return;
    this.impacts.length = 0;
    if (wear) this.impacts.push({ heading: 0, x: 0, z: 0, amount: wear });
    this.impactX = this.impactZ = 0;
    this.hp = state.hp;
    this.wrecked = state.wrecked;
    this.wheelLost = state.wheelLost;
    this.spoilerLost = state.spoilerLost;
    this.bumperLost = state.bumperLost;
    this.gripPenalty = state.wheelLost;
    this.rebuildMesh();
  }

  resetPose(x: number, z: number, heading: number, elevation = 0): void {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.airY = this.shadowY = elevation;
    this.airV = 0;
    this.dive = this.rebound = 0;
    this.boosting = this.braking = false;
    this.yawRate = 0;
    this.wallEpisode = false;
    this.impactX = this.impactZ = 0;
    this.wheelSupports.fill(elevation);
    this.inFlight = false;
    this.flipT = -1;
    this.curbBump = 0;
    this.lateralGripScale = 1;
    this.body.position.y = 0;
    this.body.rotation.x = 0;
    this.body.rotation.z = 0;
    bumperRig(this.body)?.settle();
    this.syncMesh(0);
  }

  private deformBody(impact: BodyImpact, animate = false, replay = false) {
    if (!this.heroModel) {
      // The fallback extrusion spans whole doors with two triangles. Add crease
      // detail only on impact, keeping the pristine startup mesh inexpensive.
      const shell = this.body.getObjectByName("chassis") as THREE.Mesh;
      if (shell.geometry instanceof THREE.ExtrudeGeometry) {
        const key = this.spec.body ?? "hatch";
        const detailed = detailedShells.get(key) ?? new TessellateModifier(0.32, 9).modify(shell.geometry);
        detailedShells.set(key, detailed);
        shell.geometry.dispose();
        shell.geometry = detailed.clone();
      }
    }
    const { halfWidth, halfLength, offsetX, offsetZ } = this.trafficFootprint;
    // Procedural collision bounds include the protruding wheels.
    const width = this.heroModel ? halfWidth : halfWidth - 0.21;
    const dent = contactDent(impact.heading, impact.x, impact.z, width, halfLength, impact.amount, offsetX, offsetZ);
    dentPanels(this.body, dent, animate, animate ? this.onLensBreak : undefined, replay);
    return dent;
  }

  /** x/z point from the car towards the obstacle in world space. */
  damageCar(amount: number, x=this.impactX, z=this.impactZ): void {
    if (this.hp <= 0 || amount <= 0) return;
    if (amount > 1.7) {
      const impact = { heading: this.heading, x, z, amount };
      this.impacts.push(impact);
      this.shownImpacts = this.impacts.length;
      const dent = this.deformBody(impact, true);
      const s=Math.sin(this.heading), c=Math.cos(this.heading);
      this.onImpact?.(this.pos.x-c*dent.x-s*dent.z,this.airY+.5,this.pos.z+s*dent.x-c*dent.z,amount);
    }
    this.hp = Math.max(0, this.hp - amount);
    this.applyDamageLook();
    if (this.hp < 55) this.loseSpoiler();
    if (this.hp < 30) {
      this.loseFrontBumper();
      this.loseWheel();
    }
  }

  private applyDamageLook(): void {
    const p = this.parts;
    if (!p) return;
    const stage = 1 - this.hp / 100;
    // Persistent wear is separate from individual impacts in the current race.
    if (this.bumperLost && p.bumpers[0]) p.bumpers[0].visible = false;
    if (this.spoilerLost) p.spoiler.visible = false;
    for (const material of p.glassMats) {
      if (stage <= 0.35) continue;
      material.color.setHex(stage > 0.6 ? 0x778794 : 0x46525c);
      material.roughness = 0.55;
      material.transparent = true;
      material.opacity = stage > 0.6 ? 0.85 : 0.92;
    }
  }

  /** Spoiler rips off the trunk. */
  loseSpoiler(): void {
    const spoiler = this.parts?.spoiler;
    if (this.spoilerLost || !spoiler?.children.length) return;
    this.spoilerLost = true;
    const wp = spoiler.getWorldPosition(new THREE.Vector3());
    spoiler.visible = false;
    this.onPartLost?.(wp.x, wp.z, "spoiler");
  }

  /** Front bumper tears off. */
  loseFrontBumper(): void {
    const bumper = this.parts?.bumpers[0];
    if (this.bumperLost || !bumper) return;
    this.bumperLost = true;
    const wp = bumper.getWorldPosition(new THREE.Vector3());
    bumper.visible = false;
    this.onPartLost?.(wp.x, wp.z, "bumper");
  }

  /** Rear wheel rips off; car keeps driving with a penalty. */
  loseWheel(): void {
    if (this.wheelLost) return;
    const position = this.hideRearWheel();
    if (!position) return;
    this.wheelLost = true;
    this.gripPenalty = true;
    this.onWheelLost?.(position.x, position.z);
  }

  private hideRearWheel(): THREE.Vector3 | undefined {
    const wheel = this.parts?.rearWheel;
    if (wheel) {
      const position = wheel.getWorldPosition(new THREE.Vector3());
      wheel.visible = false;
      return position;
    }
    return hideMergedRearWheel(this.body);
  }

  get replayAirborne(): boolean {
    return this.inFlight;
  }

  readReplayPose(): ReplayPose {
    const { x, y, z } = this.group.position;
    const rig = bumperRig(this.body);
    return {
      ...(rig && { bumpers: rig.capture() }),
      impactCount: this.impacts.length,
      x, y, z, heading: this.group.rotation.y - Math.PI,
      pitch: this.body.rotation.x, roll: this.body.rotation.z, suspension: this.body.position.y,
      bodyOffset: this.body.position.x, shadowY: this.shadowY,
      wheelSpin: this.wheelSpin, wheelSteer: this.wheelPivots[0]?.rotation.y ?? 0,
    };
  }

  applyReplayPose(pose: ReplayPose): void {
    // Rewind the visuals only at an impact boundary. Replaying a strike must
    // neither charge the player again nor apply another impulse to the clips.
    const count = Math.min(pose.impactCount ?? this.impacts.length, this.impacts.length);
    if (count < this.shownImpacts) {
      resetPanels(this.body);
      this.shownImpacts = 0;
    }
    while (this.shownImpacts < count) this.deformBody(this.impacts[this.shownImpacts++], false, true);
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.y = pose.heading + Math.PI;
    this.body.rotation.x = pose.pitch;
    this.body.rotation.z = pose.roll;
    this.body.position.y = pose.suspension;
    this.body.position.x = pose.bodyOffset;
    if (pose.bumpers) bumperRig(this.body)?.display(pose.bumpers);
    this.updateShadow(pose.y - pose.shadowY);
    for (const wheel of this.wheels) wheel.rotation.x = pose.wheelSpin;
    for (const pivot of this.wheelPivots) pivot.rotation.y = pose.wheelSteer;
  }

  get trafficFootprint(): TrafficPlayerFootprint {
    const size = this.heroModel?.size;
    const { L, W } = CAR_DIMENSIONS[this.spec.body ?? "hatch"] ?? CAR_DIMENSIONS.hatch;
    return {
      halfWidth: size ? size.x / 2 : W / 2 + 0.21,
      halfLength: size ? size.z / 2 : L / 2,
      offsetX: this.heroBoundsCenter.x,
      offsetZ: this.heroBoundsCenter.z,
      heading: this.heading,
      baseY: this.airY,
      height: size?.y ?? 1.5,
    };
  }

  get speed(): number {
    return this.vel.dot(this.forward(tmpF));
  }

  get forwardVec(): THREE.Vector3 {
    return this.forward(new THREE.Vector3());
  }

  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  get isFlipping(): boolean {
    return this.flipT >= 0;
  }

  gateProbes(): GateProbes {
    const { halfLength, offsetZ } = this.trafficFootprint;
    const distance = halfLength - offsetZ;
    const center = { x: this.pos.x, y: this.airY, z: this.pos.z };
    const nose = { x: center.x + Math.sin(this.heading) * distance, y: center.y, z: center.z + Math.cos(this.heading) * distance };
    return { center, nose };
  }

  alignToSimulation(): void {
    this.group.position.set(this.pos.x, this.airY, this.pos.z);
  }

  step(dt: number, input: Readonly<DriveCommand>, world: CarTerrain, arcadeDrift = false): CarStepResult {
    const res: CarStepResult = {
      speed: 0,
      drift: 0,
      latG: 0,
      onCobble: false,
      inPuddle: false,
      offRoad: false,
      impact: 0,
      rolled: false,
      airborne: false,
      landing: 0,
    };
    if (this.flipT >= 0) {
      // mid-roll: no control, slide to a stop
      this.impactX = this.impactZ = 0;
      this.flipT += dt;
      const p = Math.min(1, this.flipT / 0.9);
      this.body.rotation.z = this.flipDir * p * Math.PI * 2;
      this.body.position.y = Math.sin(p * Math.PI) * 0.8;
      this.vel.multiplyScalar(1 - 2.2 * dt);
      this.pos.addScaledVector(this.vel, dt);
      world.collideBuildings(this.pos, 1.5, this.vel, this.airY);
      if (p >= 1) {
        this.flipT = -1;
        this.body.rotation.z = 0;
        this.body.position.y = 0;
        this.vel.multiplyScalar(0.2);
        res.rolled = true;
      }
      this.syncMesh(dt);
      return res;
    }

    if (this.wrecked) {
      // coasting wreck: no throttle, no steering, heavy scrub
      input = COAST;
    }

    const initialPose = this.gateProbes();
    const fwd = this.forward(tmpF);
    let speed = this.vel.dot(fwd);

    // --- steering (less at high speed, inverted in reverse) ---
    const speedFactor = THREE.MathUtils.clamp(speed / 8, -1, 1);
    // A damaged front end reduces engine output progressively, without changing reverse or braking.
    const engineHealth = 1 - .24 * THREE.MathUtils.smoothstep(70-this.hp,0,65);
    const highSpeedDamp = 1 / (1 + Math.abs(speed) * 0.028 * this.spec.massFeel);
    const steerInput = -input.steer; // D (right) => heading decreases => +x travel
    const lateralSpeed = this.vel.x * fwd.z - this.vel.z * fwd.x;
    const saturation = this.inFlight ? 0 : driftSaturation(speed, lateralSpeed);
    // Keep countersteer available. Saturated tires lose authority to tighten the slide.
    const yawGrip = steerInput * lateralSpeed < 0 ? 1 - 0.78 * saturation : 1;
    const desiredYaw = steerInput * this.spec.steerRate * speedFactor * highSpeedDamp * yawGrip;
    this.yawRate += (desiredYaw - this.yawRate) * Math.min(1, (this.inFlight ? 3 : 24) * dt);
    this.heading += this.yawRate * dt;

    const onRoad = world.isOnRoad(this.pos.x, this.pos.z, this.airY);
    const puddle = this.inFlight ? null : world.puddleAt(this.pos.x, this.pos.z, this.airY);
    const onCobble = !this.inFlight && world.isCobble(this.pos.x, this.pos.z);
    const brakingGrip = this.inFlight ? 0 : puddle ? 0.79 : onCobble ? 0.88 : onRoad ? 1 : 0.68;
    // --- engine / brake ---
    const boosting = input.nitro && input.throttle > 0 && speed >= -0.1;
    this.boosting = boosting;
    this.braking = input.brake > 0 || input.handbrake;
    const topSpeed = this.spec.topSpeed * (this.gripPenalty ? 0.85 : 1) * (boosting ? 1.32 : 1);
    const drag = (this.inFlight ? 0.09 : onRoad ? 0.28 : 0.46) + Math.abs(speed) * 0.006;
    const dragFactor = Math.max(0, 1 - drag * dt);
    if (!this.inFlight && input.throttle > 0 && speed <= topSpeed) {
      const forwardSpeed = Math.max(0, speed);
      const fade = 1 - forwardSpeed / topSpeed;
      const push = this.spec.accel * engineHealth * (boosting ? 1.28 : 1) * fade * dt;
      // The calibrated acceleration is net of drag. Coasting still uses the full drag.
      const speedGain = Math.min(push, topSpeed - speed);
      this.vel.addScaledVector(fwd, (speedGain + forwardSpeed * drag * dt) * input.throttle / dragFactor);
    }
    // Reverse is exclusive with the service brake. Preserve braking while
    // changing direction and compensate for drag once the car is backing up.
    if (!this.inFlight && input.reverse > 0) {
      if (speed > 0.8) {
        this.vel.addScaledVector(fwd, -this.spec.brake * brakingGrip * input.reverse * dt);
      } else {
        const backwardSpeed = Math.max(0, -speed);
        const reverseLimit = this.spec.topSpeed * 0.5;
        if (backwardSpeed <= reverseLimit) {
          const gain = Math.min(this.spec.accel * 1.05 * dt, reverseLimit - backwardSpeed);
          this.vel.addScaledVector(fwd, -(gain + backwardSpeed * drag * dt) * input.reverse / dragFactor);
        }
      }
    } else if (input.brake > 0) {
      const longitudinalSpeed = this.vel.dot(fwd);
      const brakeStep = this.spec.brake * brakingGrip * input.brake * dt;
      const speedChange = THREE.MathUtils.clamp(longitudinalSpeed, -brakeStep, brakeStep);
      this.vel.addScaledVector(fwd, -speedChange);
    }

    // --- drag ---
    this.vel.multiplyScalar(dragFactor);
    if (this.wrecked) {
      this.vel.multiplyScalar(Math.max(0, 1 - 1.3 * dt));
    }

    // --- surface (ignored while airborne) ---
    res.offRoad = !onRoad && !this.inFlight;
    res.onCobble = onCobble;
    res.inPuddle = puddle !== null;
    let surfaceGrip = 1;
    if (res.inPuddle) surfaceGrip = 0.55;
    else if (res.onCobble) surfaceGrip = 0.85;
    else if (!onRoad) surfaceGrip = 0.6;

    // --- lateral grip (drift model) ---
    const fwd2 = this.forward(tmpF);
    speed = this.vel.dot(fwd2);
    tmpLat.copy(this.vel).addScaledVector(fwd2, -speed);
    const latMag = tmpLat.length();
    const holdingSlide = arcadeDrift && onRoad && !this.inFlight && speed > 3 && this.vel.lengthSq() > 64
      && input.handbrake && input.brake === 0 && input.reverse === 0;
    this.lateralGripScale = handbrakeGrip(this.lateralGripScale, input.handbrake, dt * this.spec.stability);
    const gripRate =
      this.spec.grip *
      surfaceGrip *
      (this.gripPenalty ? 0.72 : 1) *
      this.lateralGripScale *
      (1 - 0.30 * saturation) *
      (holdingSlide ? 0.76 : 1);
    // Ease the transition from a powered slide to rolling grip, especially on wet roads.
    const recovering = !input.handbrake && this.lateralGripScale < 1 && speed>5 && !arcadeDrift;
    const recovery = recovering ? 1 - .24 * THREE.MathUtils.smoothstep(latMag,3,11) : 1;
    const kill = this.inFlight ? 0 : Math.min(1, gripRate * recovery * dt);
    this.vel.addScaledVector(tmpLat, -kill);
    if (holdingSlide && input.throttle > 0 && speed > 0) {
      // Retain most of the speed lost to sideways scrub while powering through a drift.
      const speedSquaredLost = latMag * latMag * kill * (2 - kill);
      const forwardWithMomentum = Math.sqrt(speed * speed + speedSquaredLost * 0.85 * input.throttle);
      this.vel.addScaledVector(fwd2, forwardWithMomentum - speed);
    }
    res.drift = latMag;
    res.speed = speed;

    // lateral acceleration felt by the cargo (for rollover + body roll)
    const latAccel = latMag * gripRate; // ~force pulling the car sideways
    res.latG = latAccel;

    // --- collisions ---
    const incomingX=this.vel.x, incomingZ=this.vel.z;
    let wallImpact = world.collideBuildings(this.pos, 1.5, this.vel, this.airY);

    // Cross the crest at the actual point of takeoff, then integrate the remaining step in the air.
    const fromX = this.pos.x;
    const fromZ = this.pos.z;
    if (world.moveAgainstBuildings) {
      wallImpact = Math.max(wallImpact, world.moveAgainstBuildings(this.pos, this.vel, 1.5, this.airY, this.airV, dt));
    } else {
      this.pos.addScaledVector(this.vel, dt);
    }
    this.impactX = incomingX-this.vel.x;
    this.impactZ = incomingZ-this.vel.z;
    res.impact = this.wallEpisode ? 0 : wallImpact;
    this.wallEpisode = wallImpact > 0;
    const ground = world.surfaceHeightAt?.(this.pos.x, this.pos.z, this.airY) ?? world.rampHeightAt(this.pos.x, this.pos.z);
    let airStep = dt;
    let pitch = 0;
    if (!this.inFlight) {
      const jump = world.rampLaunchAt(fromX, fromZ, this.pos.x, this.pos.z, dt);
      if (jump) {
        this.inFlight = true;
        this.airY = jump.height;
        this.airV = jump.alongSpeed * 0.42 + 4;
        airStep *= 1 - jump.fraction;
      } else if (this.airY - ground > 0.65 && world.surfaceHeightAt && world.rampHeightAt(fromX, fromZ) === 0) {
        if (world.guardrails?.crossedBreach(fromX, fromZ, this.pos, this.airY)) this.damageCar(this.hp);
        this.inFlight = true;
      } else {
        this.airY = ground;
        if (ground > 0 || this.wheelSupports.some(height => height !== 0)) {
          for (let i = 0; i < this.wheelSupports.length; i++) {
            const axle = i < 2 ? 1.15 : -1.15;
            const side = i % 2 ? 0.7 : -0.7;
            const x = this.pos.x + axle * fwd2.x + side * fwd2.z;
            const z = this.pos.z + axle * fwd2.z - side * fwd2.x;
            const support = world.surfaceHeightAt?.(x, z, ground) ?? world.rampHeightAt(x, z);
            this.wheelSupports[i] = ground - support > .65 ? ground : support;
          }
          const rise = (this.wheelSupports[0] + this.wheelSupports[1] - this.wheelSupports[2] - this.wheelSupports[3]) / 2;
          pitch = Math.atan2(rise, 2.3);
          this.vel.addScaledVector(fwd2, -9.81 * Math.sin(pitch) * dt);
        }
      }
    }
    if (this.inFlight) {
      res.airborne = true;
      this.wheelSupports.fill(0);
      res.offRoad = res.onCobble = res.inPuddle = false;
      this.airY += (this.airV - 15 * airStep) * airStep;
      this.airV -= 30 * airStep;
      pitch = Math.atan2(this.airV, Math.max(7, Math.abs(speed))) * 0.42;
      if (this.airY <= ground && this.airV < 0) {
        res.landing = -this.airV;
        this.airY = ground;
        this.airV = 0;
        this.inFlight = false;
        this.vel.multiplyScalar(0.94);
      }
    }

    // --- smoke when drifting ---
    this.smokeTimer -= dt;
    if (!res.airborne && latMag > 4.6 && this.smokeTimer <= 0 && this.onSmoke) {
      this.smokeTimer = .038;
      for (const side of [-.74,.74]) {
        this.onSmoke(this.pos.x - fwd2.x*1.36 + fwd2.z*side,
          this.pos.z - fwd2.z*1.36 - fwd2.x*side, latMag>8);
      }
    }

    this.shadowY = world.shadowHeightAt?.(this.pos.x, this.pos.z, this.airY)
      ?? Math.min(this.airY, world.rampHeightAt(this.pos.x, this.pos.z));
    if (initialPose.center.x === fromX && initialPose.center.z === fromZ && wallImpact === 0
      && (fromX !== this.pos.x || fromZ !== this.pos.z)) {
      res.motion = { from: initialPose, to: this.gateProbes() };
    }
    // Load transfer and a damped landing impulse, independent of steering direction.
    if (res.landing) this.rebound = Math.min(.13,res.landing*.007);
    this.rebound *= Math.exp(-dt*12);
    const load = res.airborne ? 0 : input.throttle*.016 - input.brake*.042;
    this.dive += (load-this.dive)*(1-Math.exp(-dt*9));
    const slip = this.vel.x*fwd2.z - this.vel.z*fwd2.x;
    this.syncMesh(dt, slip, steerInput, onRoad || res.airborne, pitch + this.dive, res.landing);
    return res;
  }

  startRoll(dir: number): void {
    if (this.flipT >= 0) return;
    this.flipT = 0;
    this.flipDir = dir;
  }

  private updateShadow(height: number): void {
    const shadow = this.group.getObjectByName("blob-shadow");
    if (shadow) {
      shadow.position.y = -height + 0.02;
      shadow.scale.setScalar(1 + height * 0.035);
      if (shadow instanceof THREE.Mesh && shadow.material instanceof THREE.MeshBasicMaterial) {
        shadow.material.opacity = 1.15 / (1 + height * 0.24);
      }
    }
  }

  private syncMesh(
    dt: number,
    latMag = 0,
    steerInput = 0,
    onRoad = true,
    pitch = 0,
    landing = 0,
  ): void {
    this.animT += dt;
    this.group.position.copy(this.pos);
    this.group.position.y = this.airY;
    this.updateShadow(this.airY - this.shadowY);
    // model nose is local -z; heading's forward is (sinθ, cosθ), so offset by π
    this.group.rotation.y = this.heading + Math.PI;

    // body roll visual
    const targetRoll = this.inFlight ? 0 : THREE.MathUtils.clamp(latMag * .009,-.092,.092);
    if (!this.isFlipping) this.body.rotation.z += (targetRoll - this.body.rotation.z) * Math.min(1, dt * 8);
    this.body.rotation.x += (pitch - this.body.rotation.x) * Math.min(1, dt * (pitch > .12 ? 22 : 10));

    // curb bump
    const targetY = onRoad ? 0 : 0.14;
    this.curbBump += (targetY - this.curbBump) * Math.min(1, dt * 10);
    if (!onRoad && this.flipT < 0) {
      this.body.position.y = this.curbBump + Math.random() * 0.03;
    } else if (this.flipT < 0) {
      this.body.position.y = this.curbBump - this.rebound;
    }

    // wheels
    this.wheelSpin -= this.speed * dt / .324;
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheels[i].rotation.x = this.wheelSpin;
    }
    for (let i = 0; i < this.wheelPivots.length; i++) {
      this.wheelPivots[i].rotation.y = steerInput * 0.45;
    }

    // damaged-car wobble (missing wheel / beat-up suspension)
    if (this.gripPenalty) {
      this.body.rotation.z += Math.sin(this.animT * 23) * 0.018;
      this.body.position.x = Math.sin(this.animT * 31) * 0.03;
    }
    const grade = this.inFlight || this.isFlipping ? undefined : pitch - this.dive;
    bumperRig(this.body)?.step(this.body, dt, this.speed, grade, landing, this.onImpact);
  }

  damage(amount: number): void {
    this.cargo = Math.max(0, this.cargo - amount);
  }

  dispose(): void {
    disposeCarVisual(this.group, !!this.heroModel);
  }
}

export function disposeCarVisual(obj: THREE.Object3D, keepGeometry = false): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!keepGeometry || mesh.userData.ownCarGeometry || mesh.userData.dented) {
      mesh.geometry?.dispose();
      if (mesh.userData.dented && (!keepGeometry || mesh.userData.ownCarGeometry)) mesh.userData.originalGeometry.dispose();
    }
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
}

/** Parametric low-poly car; extruded side profile + details. */
export function buildCarMesh(
  spec: CarSpec,
  wheels: THREE.Mesh[] = [],
  pivots: THREE.Object3D[] = [],
  onParts?: (p: CarParts) => void
): THREE.Group {
  const root = new THREE.Group();
  const glassMats: THREE.MeshStandardMaterial[] = [];
  const bumpers: THREE.Mesh[] = [];
  let rearWheel: THREE.Object3D | undefined;
  const bodyMat = new THREE.MeshStandardMaterial({
    color: spec.color,
    roughness: 0.42,
    metalness: 0.32,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: spec.accent,
    roughness: 0.6,
    metalness: 0.3,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0e1a26,
    roughness: 0.1,
    metalness: 0.9,
  });
  glassMats.push(glassMat);

  const body = spec.body ?? "hatch";
  const { L, W } = CAR_DIMENSIONS[body] ?? CAR_DIMENSIONS.hatch;

  // side profile (x = forward length, y = height), extruded across width
  const s = new THREE.Shape();
  if (body === "coupe") {
    s.moveTo(-L / 2, 0.28);
    s.lineTo(-L / 2 + 0.5, 0.42); // nose
    s.lineTo(-L / 2 + 1.6, 0.62); // hood slope
    s.lineTo(-0.3, 0.78); // windshield
    s.lineTo(0.9, 0.8); // roof
    s.lineTo(1.5, 0.6); // rear glass
    s.lineTo(L / 2 - 0.4, 0.52);
    s.lineTo(L / 2, 0.4);
    s.lineTo(L / 2, 0.28);
  } else if (body === "low") {
    // sleek low fastback (RX-7 / NSX flavor)
    s.moveTo(-L / 2, 0.26);
    s.lineTo(-L / 2 + 0.55, 0.36); // low nose
    s.lineTo(-L / 2 + 1.5, 0.5); // long hood
    s.lineTo(-0.1, 0.68); // raked windshield
    s.lineTo(0.9, 0.7); // low roof
    s.lineTo(1.9, 0.52); // fastback slope
    s.lineTo(L / 2 - 0.3, 0.46);
    s.lineTo(L / 2, 0.36);
    s.lineTo(L / 2, 0.26);
  } else if (body === "sedan") {
    // notchback with a real trunk (GT-R / Evo flavor)
    s.moveTo(-L / 2, 0.28);
    s.lineTo(-L / 2 + 0.45, 0.5);
    s.lineTo(-L / 2 + 1.3, 0.6); // hood
    s.lineTo(-L / 2 + 1.5, 0.92); // windshield
    s.lineTo(0.7, 0.95); // roof
    s.lineTo(1.25, 0.62); // rear glass
    s.lineTo(1.7, 0.6); // short deck
    s.lineTo(L / 2 - 0.25, 0.52); // trunk lid
    s.lineTo(L / 2, 0.42);
    s.lineTo(L / 2, 0.28);
  } else {
    // boxy AE86 hatchback
    s.moveTo(-L / 2, 0.28);
    s.lineTo(-L / 2 + 0.3, 0.55); // flat nose
    s.lineTo(-L / 2 + 0.9, 0.58); // hood
    s.lineTo(-L / 2 + 1.15, 0.95); // windshield
    s.lineTo(0.75, 0.98); // roof
    s.lineTo(1.15, 0.6); // hatch slope
    s.lineTo(L / 2, 0.58);
    s.lineTo(L / 2, 0.28);
  }
  s.lineTo(-L / 2, 0.28);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: W - 0.3,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 1,
  });
  geo.rotateY(-Math.PI / 2); // profile nose (x=-L/2) must land on -z, where the headlights are
  geo.translate(-(W - 0.3) / 2 + 0.0, 0, 0);
  // after rotateY(PI/2): extrusion depth ran along +x; center it
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const cx = (geo.boundingBox.min.x + geo.boundingBox.max.x) / 2;
    geo.translate(-cx, 0, 0);
  }
  const bodyMesh = new THREE.Mesh(geo, bodyMat);
  bodyMesh.name = "chassis";
  bodyMesh.castShadow = true;
  root.add(bodyMesh);

  // glass cabin (slightly inset box over profile cabin area)
  const CABIN: Record<string, [number, number, number]> = {
    hatch: [0.82, 1.55, 0.15],
    coupe: [0.72, 1.7, 0.25],
    low: [0.66, 1.6, 0.28],
    sedan: [0.8, 1.75, 0.2],
  };
  const [cabinY, cabinLength, cabinZ] = CABIN[body] ?? CABIN.hatch;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.45, 0.42, cabinLength, 6, 2, 6),
    glassMat
  );
  cabin.position.set(0, cabinY, cabinZ);
  root.add(cabin);

  const bodyBounds = new THREE.Box3().setFromObject(bodyMesh);
  const bodyLength = bodyBounds.max.z - bodyBounds.min.z;
  const cabinFront = (cabinZ - cabinLength / 2 - bodyBounds.min.z) / bodyLength;
  const cabinRear = (cabinZ + cabinLength / 2 - bodyBounds.min.z) / bodyLength;
  prepareCarLivery(root, [{ mesh: bodyMesh, material: bodyMat }], bodyBounds, [
    [0.08, cabinFront - 0.01],
    [cabinRear + 0.01, 0.92],
  ], undefined, spec.liveryColor);

  // bumpers / skirt
  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(W + 0.06, 0.22, L * 0.96, 8, 2, 16),
    darkMat
  );
  skirt.position.y = 0.32;
  root.add(skirt);

  root.add(proceduralOptics(root, L, W, body));
  // panda-style black bumpers (AE86 signature look); smoother on other bodies
  if (body === "hatch") {
    const bf = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.2, 0.34, 8, 2, 2), darkMat);
    bf.position.set(0, 0.36, -L / 2 + 0.06);
    root.add(bf);
    bumpers.push(bf);
    const br = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.2, 0.3, 8, 2, 2), darkMat);
    br.position.set(0, 0.36, L / 2 - 0.04);
    root.add(br);
    bumpers.push(br);
  } else {
    const bf = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.18, 0.3, 8, 2, 2), darkMat);
    bf.position.set(0, 0.35, -L / 2 + 0.1);
    root.add(bf);
    bumpers.push(bf);
    const br = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.18, 0.3, 8, 2, 2), darkMat);
    br.position.set(0, 0.35, L / 2 - 0.1);
    root.add(br);
    bumpers.push(br);
  }

  // spoiler (one group so the whole wing tears off)
  const spoiler = new THREE.Group();
  const spoilerKind = spec.spoiler ?? "wing";
  if (spoilerKind !== "none") {
    if (spoilerKind === "duck") {
      // low ducktail lip flush with the trunk
      const lip = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.09, 0.3), darkMat);
      lip.position.set(0, 0.58, L / 2 - 0.12);
      spoiler.add(lip);
    } else {
      const big = spoilerKind === "big";
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(W - (big ? 0.1 : 0.25), big ? 0.09 : 0.07, big ? 0.6 : 0.34),
        darkMat
      );
      wing.position.set(0, big ? 1.02 : 0.95, L / 2 - (big ? 0.2 : 0.25));
      spoiler.add(wing);
      for (const sx of [-1, 1]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, big ? 0.42 : 0.32, 0.08), darkMat);
        strut.position.set(sx * (W / 2 - 0.32), big ? 0.8 : 0.76, L / 2 - (big ? 0.2 : 0.25));
        spoiler.add(strut);
        if (big) {
          // endplates
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.55), darkMat);
          plate.position.set(sx * (W / 2 - 0.06), 1.0, L / 2 - 0.2);
          spoiler.add(plate);
        }
      }
    }
  } else {
    // bare lip so "spoiler lost" still has something to tear off
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.06, 0.16), darkMat);
    lip.position.set(0, 0.55, L / 2 - 0.06);
    spoiler.add(lip);
    // upgrade-grown GT wing (revealed by applyUpgradeLooks)
    spoiler.userData.procedural = true;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.07, 0.4), darkMat);
    wing.position.set(0, 1.06, L / 2 - 0.2);
    spoiler.add(wing);
    for (const sx of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.08), darkMat);
      strut.position.set(sx * (W / 2 - 0.3), 0.88, L / 2 - 0.2);
      spoiler.add(strut);
    }
    spoiler.visible = false;
  }
  spoiler.name = "hero-spoiler";
  root.add(spoiler);

  // underglow in the car's own color
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.7, L + 0.5),
    new THREE.MeshBasicMaterial({
      color: spec.color,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.06;
  glow.name = "hero-underglow";
  root.add(glow);

  // wheels: pivots for steering (front), spin meshes inside
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x0c0d10,
    roughness: 0.9,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xb8c0cc,
    roughness: 0.3,
    metalness: 0.8,
  });
  const wz = body === "hatch" ? 1.32 : body === "sedan" ? 1.48 : 1.42;
  const wx = W / 2 + 0.08;
  const positions: [number, number, boolean][] = [
    [-wx, -wz, true],
    [wx, -wz, true],
    [-wx, wz, false],
    [wx, wz, false],
  ];
  for (const [x, z, front] of positions) {
    const pivot = new THREE.Group();
    pivot.name = "wheel-pivot";
    pivot.position.set(x, 0.34, z);
    const tire = new THREE.Mesh(wheelGeo, wheelMat);
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.28, 10),
      rimMat
    );
    rim.rotation.z = Math.PI / 2;
    const spinGroup = new THREE.Group();
    spinGroup.add(tire);
    spinGroup.add(rim);
    pivot.add(spinGroup);
    root.add(pivot);
    wheels.push(spinGroup as unknown as THREE.Mesh);
    if (!front && x < 0) rearWheel = pivot;
    if (front) pivots.push(pivot);
  }

  onParts?.({ glassMats, bumpers, rearWheel, spoiler });
  return root;
}

/**
 * Hero body from the design-asset library (detailed GLB-style model).
 * The cached template is cloned with per-instance materials; body paint is
 * recolored to the spec color. Wheel parents are detected by name pattern,
 * wrapped in steering pivots (front pair), and registered for spin/loss.
 * Geometry stays shared with the template except for generated effects.
 */
export function buildHeroMesh(
  spec: CarSpec,
  model: LoadedModel,
  wheels: THREE.Mesh[] = [],
  pivots: THREE.Object3D[] = [],
  onParts?: (p: CarParts) => void
): THREE.Group {
  const root = new THREE.Group();
  const inner = model.root.clone(true);
  root.add(inner);
  const s = model.size;

  // per-instance materials + body recolor
  const glassMats: THREE.MeshStandardMaterial[] = [];
  const paintSurfaces: PaintSurface[] = [];
  // Keep the template immutable, while letting separate body panels on this
  // car share exactly one paint material (including the removable wing).
  const materialClones = new Map<THREE.Material, THREE.Material>();
  let bodyMesh: THREE.Mesh | null = null;
  inner.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.material) return;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(
      (m) => {
        let c = materialClones.get(m);
        if (!c) {
          c = m.clone();
          materialClones.set(m, c);
        }
        const sm = c as THREE.MeshStandardMaterial;
        // A single GLB material can span both lights. The per-corner rig owns all emission.
        if (sm.isMeshStandardMaterial && /lamp|light|lens|optic/i.test(sm.name)) sm.emissiveIntensity = 0;
        if (!spec.preserveFactoryMaterials && /body|paint/i.test(c.name) && sm.color) {
          sm.color.set(spec.color);
          if ("metalness" in sm) sm.metalness = 0.2;
          if ("roughness" in sm) sm.roughness = 0.42;
          if (!bodyMesh && /body/i.test(c.name)) bodyMesh = mesh;
          if (sm.isMeshStandardMaterial && !/glass|window/i.test(c.name)) {
            paintSurfaces.push({ mesh, material: sm });
          }
        }
        if (/glass/i.test(c.name) && sm.color) glassMats.push(sm);
        return c;
      }
    );
    mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
  });
  if (!bodyMesh) bodyMesh = (inner.getObjectByProperty("type", "Mesh") as THREE.Mesh) ?? new THREE.Mesh();

  // wheel parents — name patterns differ per asset pack; first hit wins
  const WHEEL_PATTERNS = [/^wheel hub/i, /^dark wheel inset/i, /^hub_center/i];
  let hubNodes: THREE.Object3D[] = [];
  for (const re of WHEEL_PATTERNS) {
    const found: THREE.Object3D[] = [];
    inner.traverse((o) => {
      if (re.test(o.name)) found.push(o);
    });
    if (found.length === 4) {
      hubNodes = found;
      break;
    }
  }
  inner.updateWorldMatrix(true, true);
  // nose is local -z: front = smaller z. order [FL, FR, RL, RR] (x<0 = left)
  const pos = hubNodes.map((h) => h.getWorldPosition(new THREE.Vector3()));
  const idx = hubNodes.map((_, i) => i).sort((a, b) => pos[a].z - pos[b].z);
  const front = idx.slice(0, 2).sort((a, b) => pos[a].x - pos[b].x);
  const rear = idx.slice(2, 4).sort((a, b) => pos[a].x - pos[b].x);
  const order = [...front, ...rear];

  let rearWheel: THREE.Object3D | undefined;
  order.forEach((i, k) => {
    const hub = hubNodes[i];
    wheels.push(hub as unknown as THREE.Mesh);
    const parent = hub.parent;
    if (k === 2) rearWheel = parent?.name.startsWith("wheel_carrier_") ? parent : hub;
    if (k >= 2 || !parent) return;
    if (parent.name.startsWith("wheel_carrier_")) {
      // Fixed brake parts steer with the carrier, while the assembly spins inside it.
      pivots.push(parent);
      return;
    }
    const pivot = new THREE.Group();
    pivot.position.copy(hub.position);
    parent.add(pivot);
    pivot.attach(hub);
    pivots.push(pivot);
  });

  // spoiler: collect wing nodes (may be empty for sedans/hatchbacks)
  const spoiler = new THREE.Group();
  spoiler.name = "hero-spoiler";
  const wingNodes: THREE.Object3D[] = [];
  inner.traverse((o) => {
    if (/rear wing|wing pedestal|spoiler/i.test(o.name)) wingNodes.push(o);
  });
  // bodyBox and generated wing dimensions are measured in the outer car's
  // normalized frame; keep the spoiler in that same frame, outside the GLB's
  // yaw/scale wrapper, to avoid transforming its position twice.
  root.add(spoiler);
  if (wingNodes.length) {
    // reparent only the outermost wing nodes into the removable spoiler group
    const roots = wingNodes.filter(
      (w) => !wingNodes.some((o) => o !== w && isDescendant(w, o))
    );
    for (const r of roots) spoiler.attach(r);
  }

  // soft radial underglow in the car's own color (hard-edged plane reads as a slab)
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(s.x + 1.0, s.z + 1.2),
    new THREE.MeshBasicMaterial({
      color: spec.color,
      map: getCarGlowTexture(),
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.06;
  glow.name = "hero-underglow";
  glow.userData.ownCarGeometry = true;
  root.add(glow);

  if (!prepareVehicleAppearance(root, spec)) {
    prepareHeroLivery(root, inner, spec.glb, bodyMesh, paintSurfaces, spec.liveryColor);
  }
  mountBumpers(root, inner);
  root.add(vehicleOptics(spec.glb));
  onParts?.({
    glassMats,
    bumpers: [],
    rearWheel,
    spoiler,
  });
  return root;
}

/** The stock BMW groups the four tires, rims and calipers into three meshes. */
export function hideMergedRearWheel(root: THREE.Group): THREE.Vector3 | undefined {
  const assembly = root.getObjectByName("WHeelsandrims_2");
  if (!assembly) return;

  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const bounds = new THREE.Box3();
  const meshes: { mesh: THREE.Mesh; toCar: THREE.Matrix4 }[] = [];
  assembly.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const toCar = new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld);
    object.geometry.computeBoundingBox();
    bounds.union(object.geometry.boundingBox!.clone().applyMatrix4(toCar));
    meshes.push({ mesh: object, toCar });
  });
  const center = bounds.getCenter(new THREE.Vector3());
  const removed = new THREE.Box3();
  const point = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  for (const { mesh, toCar } of meshes) {
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute("position");
    const index = geometry.getIndex();
    const kept: number[] = [];
    const vertex = (i: number) => index ? index.getX(i) : i;
    for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
      centroid.set(0, 0, 0);
      for (let j = 0; j < 3; j++) centroid.add(point.fromBufferAttribute(positions, vertex(i + j)));
      centroid.multiplyScalar(1 / 3).applyMatrix4(toCar);
      const rearLeft = centroid.x < center.x && centroid.z > center.z;
      for (let j = 0; j < 3; j++) {
        const id = vertex(i + j);
        if (rearLeft) removed.expandByPoint(point.fromBufferAttribute(positions, id).applyMatrix4(toCar));
        else kept.push(id);
      }
    }
    if (kept.length === (index?.count ?? positions.count)) continue;
    mesh.geometry = geometry.clone().setIndex(kept);
    mesh.userData.ownCarGeometry = true;
  }
  if (!removed.isEmpty()) return root.localToWorld(removed.getCenter(point));
}

let carGlowTexture: THREE.CanvasTexture | undefined;

export function getCarGlowTexture(): THREE.CanvasTexture {
  if (carGlowTexture) return carGlowTexture;
  const gc = document.createElement("canvas");
  gc.width = gc.height = 128;
  const gg = gc.getContext("2d")!;
  const grad = gg.createRadialGradient(64, 64, 6, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,0.85)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.25)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  gg.fillStyle = grad;
  gg.fillRect(0, 0, 128, 128);
  carGlowTexture = new THREE.CanvasTexture(gc);
  return carGlowTexture;
}

function isDescendant(node: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = node.parent;
  while (p) {
    if (p === ancestor) return true;
    p = p.parent;
  }
  return false;
}

export interface UpgradeLevels {
  engine: number;
  tires: number;
  suspension: number;
  turbo: number;
}

/** Reveal visual upgrades for paint, procedural wings, underglow, and wheel tint. */
export function applyUpgradeLooks(root: THREE.Object3D, up: UpgradeLevels): void {
  const total = up.engine + up.tires + up.suspension + up.turbo;
  const spoiler = root.getObjectByName("hero-spoiler");
  if (spoiler?.userData.procedural) {
    spoiler.visible = up.suspension + up.turbo >= 2;
  }
  setCarLiveryVisible(root, up.engine >= 2 || total >= 7);
  const glow = root.getObjectByName("hero-underglow") as THREE.Mesh | undefined;
  if (glow) {
    const mat = glow.material as THREE.MeshBasicMaterial;
    const tiers = [0x35405c, 0x22d3ee, 0xa855f7, 0xff7a1a];
    const t = Math.max(0, Math.min(up.turbo, 3));
    mat.color.setHex(tiers[t]);
    mat.opacity = 0.45 + t * 0.15;
  }
  const tireTint = [0, 0x3a4150, 0x232833, 0x101218][Math.max(0, Math.min(up.tires, 3))];
  if (tireTint) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !/hub|wheel/i.test(mesh.name)) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const sm = m as THREE.MeshStandardMaterial;
        if (sm.color) sm.color.setHex(tireTint);
      }
    });
  }
}
