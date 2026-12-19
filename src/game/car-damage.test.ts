import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Car } from "./car";
import { SEASON_STARTER_CAR, STARTER_CAR } from "./config";
import { Pavement } from "./pavement";
import { intactBody } from "./profile/model";
import { contactDent, dentPanels } from "./vehicle/dents";
import { lampMounts, vehicleOptics } from "./vehicle/optics";
import { VehicleBeams } from "./vehicle/road-lights";
import { streetCar } from "./vehicle/street-cars";

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {}, fillText() {},
    }) }),
  });
});

it("loses the rear wheel at low body health without moving the chassis or leaving the carrier behind", () => {
  const rig = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 2), new THREE.MeshStandardMaterial({ name: "body" }));
  chassis.name = "chassis";
  chassis.scale.setScalar(2.1); // GLB quantization transforms need not be unit scale.
  rig.add(chassis);
  for (const [corner, x, z] of [["FL", -0.8, -1.3], ["FR", 0.8, -1.3], ["RL", -0.8, 1.3], ["RR", 0.8, 1.3]] as const) {
    const carrier = new THREE.Group();
    carrier.name = `wheel_carrier_${corner}`;
    carrier.position.set(x, 0.34, z);
    const hub = new THREE.Group();
    hub.name = `hub_center_${corner}`;
    carrier.add(hub, new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.2)));
    rig.add(carrier);
  }
  const car = new Car(STARTER_CAR);
  const model = { root: rig, size: new THREE.Vector3(1.8, 1.2, 4.2) };
  car.setHeroModel(model);
  car.resetPose(28, -12, Math.PI / 3);
  const debris = vi.fn();
  car.onWheelLost = debris;

  const left = car.group.getObjectByName("wheel_carrier_RL")!;
  const wheelPosition = left.getWorldPosition(new THREE.Vector3());
  car.damageCar(75);

  expect(car.group.getObjectByName("chassis")?.scale.toArray()).toEqual([2.1, 2.1, 2.1]);
  expect(left.visible).toBe(false);
  expect(car.group.getObjectByName("wheel_carrier_RR")?.visible).toBe(true);
  expect(car.gripPenalty).toBe(true);
  expect(debris).toHaveBeenCalledExactlyOnceWith(wheelPosition.x, wheelPosition.z);

  car.setSpec(car.spec);
  expect(car.group.getObjectByName("wheel_carrier_RL")?.visible).toBe(false);
  expect(debris).toHaveBeenCalledTimes(1);

  car.repair();
  expect(car.group.getObjectByName("wheel_carrier_RL")?.visible).toBe(true);
  expect(car.gripPenalty).toBe(false);
  car.dispose();
});

function optics(car: Car) {
  return car.group.getObjectByName("lens-glow") as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

function broken(car: Car) {
  return lampMounts(optics(car)).map(lamp => lamp.broken);
}

it.each([
  [-1, -1, 0, Math.PI],
  [1, -1, 1, Math.PI / 2],
  [-1, 1, 2, 0],
  [1, 1, 3, -Math.PI / 3],
])("breaks just the struck procedural corner (%i, %i) even under braking", (side, end, index, angle) => {
  const car = new Car(SEASON_STARTER_CAR);
  car.resetPose(105, -28, angle);
  const probe = new THREE.Texture();
  car.reflect(probe);
  const x = side * 0.62, z = end * 2.35;
  const hit = (damage: number) => car.damageCar(damage,
    -Math.cos(angle) * x - Math.sin(angle) * z, Math.sin(angle) * x - Math.cos(angle) * z);
  const original = lampMounts(optics(car))[index].position.clone();
  hit(5);
  expect(broken(car)).toEqual([false, false, false, false]);
  expect((original.z - lampMounts(optics(car))[index].position.z) * end).toBeGreaterThan(0.03);
  hit(18);
  car.braking = true;
  car.reflect(probe);
  expect(broken(car)).toEqual([0, 1, 2, 3].map(i => i === index));
  expect(optics(car).material.uniforms.braking.value).toBe(1);
  car.repair();
  expect(broken(car)).toEqual([false, false, false, false]);
  expect(lampMounts(optics(car))[index].position).toEqual(original);
  car.dispose();
});

it("dents the middle of a procedural door without flattening wheels, opposite panels or lamps", () => {
  const car = new Car(STARTER_CAR);
  const shell = car.group.getObjectByName("chassis") as THREE.Mesh;
  const startupCount = shell.geometry.getAttribute("position").count;
  car.damageCar(17, -1, 0);
  const source = (shell.userData.originalGeometry as THREE.BufferGeometry).getAttribute("position");
  const current = shell.geometry.getAttribute("position");
  expect(current.count).toBeGreaterThan(startupCount);
  let depth = 0, opposite = 0;
  for (let i = 0; i < source.count; i++) {
    if (source.getX(i) > 0) opposite = Math.max(opposite, Math.abs(current.getX(i) - source.getX(i)));
    if (Math.abs(source.getZ(i)) < 0.25) depth = Math.max(depth, current.getX(i) - source.getX(i));
  }
  expect(depth).toBeGreaterThan(0.12);
  expect(opposite).toBe(0);
  expect(broken(car)).toEqual([false, false, false, false]);
  car.group.traverse(node => {
    if (node instanceof THREE.Mesh && node.geometry instanceof THREE.CylinderGeometry) {
      expect(node.userData.dented).toBeUndefined();
    }
  });
  car.dispose();
});

it("keeps off-centre quantized GLB damage private, cumulative and stable through a visual rebuild", () => {
  const geometry = new THREE.BoxGeometry(2, 2, 2, 6, 4, 8);
  const packed = Int16Array.from(geometry.attributes.position.array, n => Math.round(n * 32767));
  const initial = packed.slice();
  geometry.setAttribute("position", new THREE.Int16BufferAttribute(packed, 3, true));
  const dispose = vi.spyOn(geometry, "dispose");
  const chassis = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: "body" }));
  chassis.name = "chassis";
  chassis.scale.set(0.9, 0.45, 2.1);
  chassis.rotation.y = -Math.PI / 2;
  const root = new THREE.Group().add(chassis);
  root.rotation.y = Math.PI / 2;
  root.position.set(0.16, 0.59, 0.16);
  const model = { root, size: new THREE.Vector3(1.8, 0.9, 4.2) };
  const car = new Car(STARTER_CAR), other = new Car(STARTER_CAR);
  const panel = (c: Car) => (c.group.getObjectByName("chassis") as THREE.Mesh).geometry;
  other.setHeroModel(model);
  car.setHeroModel(model);
  car.resetPose(20, -12, Math.PI);
  const impact = vi.fn();
  car.onImpact = impact;
  car.damageCar(6, -0.6, -2.1);
  expect(impact.mock.calls[0][0]).toBeCloseTo(20 + 0.16 - 0.6);
  expect(impact.mock.calls[0][2]).toBeCloseTo(-12 + 0.16 - 2.1);
  const deformed = panel(car);
  expect(deformed).not.toBe(geometry);
  expect(deformed.attributes.position.array).toBeInstanceOf(Float32Array);
  const deepest = () => {
    const pos = deformed.attributes.position;
    let depth = 0;
    for (let i = 0; i < pos.count; i++) depth = Math.max(depth, 2.1 * (pos.getZ(i) - geometry.attributes.position.getZ(i)));
    return depth;
  };
  const first = deepest();
  expect(first).toBeGreaterThan(0.07);
  expect(broken(car)).toEqual([false, false, false, false]);
  car.damageCar(6, -0.6, -2.1);
  expect(deepest()).toBeGreaterThan(first);
  expect(panel(car)).toBe(deformed);
  expect(broken(car)).toEqual([true, false, false, false]);
  car.damageCar(20, 0.6, 2.1);
  expect(broken(car)).toEqual([true, false, false, true]);
  car.setSpec({ ...car.spec, liveryColor: 0x2196ff });
  expect(panel(car).attributes.position.array).toEqual(deformed.attributes.position.array);
  expect(broken(car)).toEqual([true, false, false, true]);
  expect(impact).toHaveBeenCalledTimes(3);
  expect(panel(other)).toBe(geometry);
  expect(geometry.attributes.position.array).toEqual(initial);
  expect(broken(other)).toEqual([false, false, false, false]);
  car.restoreBody(intactBody());
  expect(panel(car)).toBe(geometry);
  expect(broken(car)).toEqual([false, false, false, false]);
  car.dispose();
  other.dispose();
  expect(dispose).not.toHaveBeenCalled();
});

it("anchors the beam and LED to a displaced panel, including replay suspension and a late model", () => {
  const car = new Car(STARTER_CAR);
  const beams = new VehicleBeams();
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08, 2, 2, 1),
    new THREE.MeshStandardMaterial({ name: "headlight", emissive: 0xffffcc }));
  lens.name = "left-lens";
  const stock = vehicleOptics(STARTER_CAR.glb);
  const rest = lampMounts(stock)[0].position.clone();
  lens.position.copy(rest);
  lens.position.z += .04;
  stock.geometry.dispose();
  stock.material.dispose();
  const rig = new THREE.Group().add(lens);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.2, 4.2, 6, 4, 10));
  frame.position.y = 0.6;
  rig.add(frame);
  car.damageCar(6, -0.55, -2.1);
  beams.update(car.group);
  car.setHeroModel({root: rig, size: new THREE.Vector3(1.8, 1.2, 4.2)});
  const moved = car.group.getObjectByName("left-lens") as typeof lens;
  const glow = optics(car);
  const mount = lampMounts(glow)[0];
  const center = new THREE.Vector3();
  for (let i = 0; i < 4; i++) center.add(new THREE.Vector3().fromBufferAttribute(glow.geometry.attributes.position, i));
  center.divideScalar(4);
  expect(center.distanceTo(mount.position)).toBeLessThan(1e-6);
  expect(center.z - rest.z).toBeGreaterThan(.05);
  const surface = moved.geometry.attributes.position;
  const close = Array.from({length: surface.count}, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(surface, i).add(moved.position).distanceTo(center));
  expect(Math.min(...close)).toBeLessThan(1e-5);
  car.applyReplayPose({ ...car.readReplayPose(), suspension: 0.1, bodyOffset: 0.02, roll: -0.07, pitch: 0.1 });
  beams.update(car.group);
  const expected = center.clone().applyMatrix4(glow.parent!.matrix);
  expect(new THREE.Vector3().copy(beams.value[0]).distanceTo(expected)).toBeLessThan(1e-6);
  const shatter = vi.fn();
  car.onLensBreak = shatter;
  expect(glow.children).toHaveLength(0);
  car.damageCar(15, -0.55, -2.1);
  expect(shatter).toHaveBeenCalledTimes(1);
  const socket = glow.getObjectByName("shattered-lens-0") as THREE.Mesh;
  expect(socket.geometry.attributes.position.count).toBeGreaterThan(300);
  expect(glow.children).toHaveLength(1);
  const dispose = vi.spyOn(socket.geometry, "dispose");
  car.damageCar(5, -0.55, -2.1);
  expect(shatter).toHaveBeenCalledTimes(1);
  car.braking = true;
  car.reflect(new THREE.Texture());
  beams.update(car.group);
  expect(beams.value.map(v => v.w)).toEqual([0, 1, 1, 1]);
  expect(glow.geometry.attributes.broken.getX(0)).toBe(1);
  expect(moved.material.emissiveIntensity).toBe(0);
  expect(lens.material.emissiveIntensity).toBe(1);
  car.repair();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(optics(car).children).toHaveLength(0);
  beams.update(car.group);
  expect(beams.value.map(v => v.w)).toEqual([1, 1, 1, 1]);
  car.dispose();
});

it("changes only the struck clone's glow and ground beam when a street-car template is shared", () => {
  const template = streetCar(new THREE.Group(), "police");
  const clone = template.clone(true);
  const lamp = (root: THREE.Group) => root.getObjectByName("lens-glow") as THREE.Mesh;
  const road = (root: THREE.Group) => root.getObjectByName("traffic-shadow") as THREE.Mesh;
  dentPanels(clone, contactDent(Math.PI, 0.61, -2.3, 0.9, 2.3, 5));
  const right = lampMounts(lamp(clone))[1];
  expect(road(clone).geometry.attributes.rightBeam.getY(0)).toBeCloseTo(-right.position.z);
  expect(road(clone).geometry.attributes.rightBeam.getZ(0)).toBe(1);
  dentPanels(clone, contactDent(Math.PI, 0.61, -2.3, 0.9, 2.3, 18));
  expect(road(clone).geometry.attributes.rightBeam.getZ(0)).toBe(0);
  expect(road(clone).geometry.attributes.leftBeam.getZ(0)).toBe(1);
  expect(road(template).geometry.attributes.rightBeam.getZ(0)).toBe(1);
  expect(lampMounts(lamp(template))[1].broken).toBe(false);
  for (const mesh of [lamp(clone), road(clone)]) {
    expect(mesh.userData.originalGeometry).toBe((template.getObjectByName(mesh.name) as THREE.Mesh).geometry);
  }
});

it("updates the pavement shader on skipped reflection frames and clears failed lamps after a reset", () => {
  vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
  const pavement = new Pavement();
  const material = new THREE.MeshStandardMaterial();
  pavement.install(material);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
  const renderer = {
    getRenderTarget: () => null, setRenderTarget() {}, render: vi.fn(),
  } as unknown as THREE.WebGLRenderer;
  material.onBeforeCompile(shader, renderer);
  expect(shader.fragmentShader).toContain("uniform vec4 vehicleLamps[4]");
  const car = new Car(SEASON_STARTER_CAR);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const render = () => {
    pavement.render(renderer, scene, camera, car.group, true, 0);
    return (shader.uniforms.vehicleLamps.value as THREE.Vector4[]).map(v => v.w);
  };
  expect(render()).toEqual([1, 1, 1, 1]);
  car.damageCar(24, 1, 1);
  expect(render()).toEqual([1, 1, 1, 0]);
  expect(renderer.render).toHaveBeenCalledTimes(1);
  car.restoreBody({ ...intactBody(), hp: 0, wrecked: true });
  expect(render()).toEqual([0, 0, 1, 1]);
  car.restoreBody(intactBody());
  expect(render()).toEqual([1, 1, 1, 1]);
  car.dispose();
  material.dispose();
  pavement.dispose();
});


it("seeks across a shattered headlight without repeating the impact on the live car", () => {
  const car = new Car(SEASON_STARTER_CAR);
  const scatter = vi.fn();
  car.onLensBreak = scatter;
  const before = car.readReplayPose();
  car.damageCar(24, -.56, -2.1);
  const after = car.readReplayPose();
  expect(broken(car)).toEqual([true, false, false, false]);
  for (let i = 0; i < 2; i++) {
    car.applyReplayPose(before);
    expect(broken(car)).toEqual([false, false, false, false]);
    expect(optics(car).children).toHaveLength(0);
    car.applyReplayPose(after);
    expect(broken(car)).toEqual([true, false, false, false]);
    expect(optics(car).children).toHaveLength(1);
  }
  expect(car.hp).toBe(76);
  expect(scatter).toHaveBeenCalledTimes(1);
  car.dispose();
});
