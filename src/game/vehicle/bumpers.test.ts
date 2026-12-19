import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Car, buildHeroMesh, disposeCarVisual } from "../car";
import { STARTER_CAR } from "../config";
import { intactBody } from "../profile/model";
import { COAST } from "./drive-command";
import { bumperRig, interpolateBumpers } from "./bumpers";
import { contactDent, dentPanels, storedDamage } from "./dents";

const flat = {
  isOnRoad: () => true, isCobble: () => false, puddleAt: () => null, collideBuildings: () => 0,
  rampHeightAt: () => 0, rampLaunchAt: () => null,
};
beforeEach(() => {
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
  }) }) });
});
afterEach(() => vi.unstubAllGlobals());

function fixture(bottom = 0.29) {
  // A scaled wrapper, one multi-primitive bumper and a separate trim node.
  const root = new THREE.Group();
  root.scale.set(1.7, 1.3, 1.4);
  const local = new THREE.Group();
  local.scale.set(1 / 1.7, 1 / 1.3, 1 / 1.4);
  root.add(local);
  function panel(name: string, w: number, h: number, d: number, y: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d, 12, 3, 3), new THREE.MeshStandardMaterial());
    mesh.name = name;
    mesh.position.set(0, y, z);
    return mesh;
  }
  const rear = new THREE.Group();
  rear.name = "rear_bumper";
  rear.add(panel("rear_bumper_skin", 1.76, 0.18, 0.3, bottom + 0.09, 1.95));
  local.add(rear, panel("rear_bumper_trim", 1.71, 0.04, 0.035, bottom + 0.13, 2.09),
    panel("front_bumper", 1.76, 0.18, 0.3, bottom + 0.09, -1.95),
    panel("chassis", 1.8, 1.2, 3.84, 0.6, 0));
  return { root, size: new THREE.Vector3(1.8, 1.2, 4.2) };
}

function vehicle(model = fixture()) {
  const car = new Car(STARTER_CAR);
  car.setHeroModel(model);
  return car;
}

function mesh(root: THREE.Object3D, name = "rear_bumper_skin") {
  return root.getObjectByName(name) as THREE.Mesh;
}

function step(car: Car, frames: number) {
  for (let i = 0; i < frames; i++) car.step(1 / 60, COAST, flat);
}

it("crushes one corner, keeps the far bracket fixed and damps the loose end together with its trim", () => {
  const model = fixture();
  const car = vehicle(model);
  const skin = mesh(car.group);
  const front = mesh(car.group, "front_bumper");
  const trim = mesh(car.group, "rear_bumper_trim");
  const fixed = () => skin.localToWorld(new THREE.Vector3(0.88, 0.09, -0.15));
  const tip = () => skin.localToWorld(new THREE.Vector3(-0.88, -0.09, 0.15));
  const anchor = fixed(), initial = tip();
  const relative = () => {
    car.group.updateWorldMatrix(true, true);
    return skin.matrixWorld.clone().invert().multiply(trim.matrixWorld);
  };
  const attached = relative();
  car.damageCar(6, -0.69, 2.1);
  expect(skin.geometry).not.toBe(mesh(model.root).geometry);
  expect(car.readReplayPose().bumpers!.rear!.loose).toBe(0);
  expect(tip().distanceTo(initial)).toBeLessThan(1e-6);
  car.damageCar(18, -0.69, 2.1);
  expect(car.readReplayPose().bumpers!.rear!.loose).toBe(1);
  expect(front.geometry).toBe(mesh(model.root, "front_bumper").geometry);
  expect(skin.parent!.parent).toBe(trim.parent);
  let largestDrop = 0;
  for (let i = 0; i < 80; i++) {
    step(car, 1);
    expect(fixed().distanceTo(anchor)).toBeLessThan(1e-5);
    largestDrop = Math.max(largestDrop, initial.y - tip().y);
  }
  const steady = tip();
  expect(largestDrop).toBeGreaterThan(initial.y - steady.y + 0.02);
  expect(largestDrop).toBeLessThan(0.30);
  expect(initial.y - steady.y).toBeGreaterThan(0.1);
  expect(relative().elements).toEqual(attached.elements.map(n => expect.closeTo(n, 6)));
  step(car, 100);
  expect(tip().distanceTo(steady)).toBeLessThan(0.01);
  expect(mesh(model.root).userData.dented).toBeUndefined();
  car.dispose();
});

it("limits sag against the road and sends sparse scrape sparks only in moving contact", () => {
  const car = vehicle(fixture(0.105));
  car.resetPose(22, -9, Math.PI);
  car.damageCar(20, 0.72, 2.1);
  const sparks = vi.fn();
  car.onImpact = sparks;
  step(car, 60);
  expect(sparks).not.toHaveBeenCalled();
  car.vel.z = -18;
  for (let i = 0; i < 60; i++) {
    step(car, 1);
    car.group.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(mesh(car.group), true);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.001);
  }
  expect(sparks.mock.calls.length).toBeGreaterThan(0);
  expect(sparks.mock.calls.length).toBeLessThanOrEqual(4);
  expect(sparks.mock.calls[0][0]).toBeGreaterThan(22.5);
  expect(sparks.mock.calls[0][1]).toBeLessThan(0.03);
  sparks.mockClear();
  car.startRoll(1);
  step(car, 20);
  expect(sparks).not.toHaveBeenCalled();
  car.dispose();
});

it("crushes the low lip and catches a fold between the extreme corners before it clips the ground", () => {
  const model = fixture(0.21);
  const surface = mesh(model.root).geometry.attributes.position;
  const lip: number[] = [];
  for (let i = 0; i < surface.count; i++) {
    if (surface.getX(i) > 0.7 && surface.getX(i) < 0.8 && surface.getY(i) < -0.08) {
      surface.setY(i, -0.18);
      lip.push(i);
    }
  }
  const car = vehicle(model);
  car.damageCar(22, 0.62, 2.1);
  const panel = mesh(car.group);
  const after = panel.geometry.attributes.position;
  expect(Math.max(...lip.map(i => surface.getZ(i) - after.getZ(i)))).toBeGreaterThan(0.12);
  let lowest = Infinity;
  for (let frame = 0; frame < 60; frame++) {
    step(car, 1);
    car.group.updateWorldMatrix(true, true);
    lowest = Math.min(lowest, new THREE.Box3().setFromObject(panel, true).min.y);
  }
  expect(lowest).toBeCloseTo(0.008, 2);
  car.dispose();
});

it("responds to braking and landing while ordinary side hits leave the mounts intact", () => {
  const car = vehicle(fixture(0.35));
  car.damageCar(21, 1, 0);
  expect(car.readReplayPose().bumpers!.rear!.loose).toBe(0);
  expect(car.readReplayPose().bumpers!.front!.loose).toBe(0);
  car.damageCar(17, 0.6, 2.1);
  car.vel.z = -22;
  step(car, 60);
  const coast = car.readReplayPose().bumpers!.rear!;
  for (let i = 0; i < 8; i++) car.step(1 / 60, { ...COAST, brake: 1 }, flat);
  const brake = car.readReplayPose().bumpers!.rear!;
  expect(brake.swing).toBeLessThan(coast.swing - 0.01);
  expect(Math.abs(brake.swing)).toBeLessThanOrEqual(0.06);
  car.resetPose(0, 0, Math.PI, 3);
  const drop = { ...flat, surfaceHeightAt: () => 0 };
  let verticalSpeed = 0;
  for (let i = 0; i < 60 && !verticalSpeed; i++) verticalSpeed = car.step(1 / 60, COAST, drop).landing;
  expect(verticalSpeed).toBeGreaterThan(10);
  const atContact = car.readReplayPose().bumpers!.rear!;
  step(car, 5);
  expect(car.readReplayPose().bumpers!.rear!.drop).toBeGreaterThan(atContact.drop);
  car.dispose();
});

it("keeps the dent independent of spring phase and holds the centre retainer after both clips fail", () => {
  const model = fixture();
  const a = vehicle(model), b = vehicle(model);
  for (const car of [a, b]) car.damageCar(20, -0.68, 2.1);
  step(a, 12);
  for (const car of [a, b]) car.damageCar(20, 0.68, 2.1);
  expect(mesh(a.group).geometry.attributes.position.array).toEqual(mesh(b.group).geometry.attributes.position.array);
  expect(a.readReplayPose().bumpers!.rear!.loose).toBe(3);
  expect(a.readReplayPose().bumpers!.front!.loose).toBe(0);
  step(a, 45);
  expect(a.readReplayPose().bumpers!.rear!.drop).toBeGreaterThan(0.12);
  expect(a.readReplayPose().bumpers!.rear!.drop).toBeLessThanOrEqual(0.25);
  expect(a.bumperLost).toBe(false);
  a.dispose();
  b.dispose();
});

it("seeks across a fracture without advancing the simulation, then resets, rebuilds and repairs", () => {
  const model = fixture();
  const car = vehicle(model);
  const mount = car.group.getObjectByName("front-bumper-mount")!;
  const before = car.readReplayPose();
  car.damageCar(10, 0.7, -2.1);
  car.damageCar(10, 0.7, -2.1);
  step(car, 5);
  const first = car.readReplayPose();
  expect(first.bumpers!.front!.loose).toBe(2);
  step(car, 8);
  const live = car.readReplayPose();
  const finish = mount.quaternion.clone();
  car.applyReplayPose({ ...before, bumpers: interpolateBumpers(before.bumpers, first.bumpers, 0.5) });
  expect(mount.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6);
  car.applyReplayPose({ ...first, bumpers: interpolateBumpers(first.bumpers, live.bumpers, 0.5) });
  expect(mount.rotation.z).toBeCloseTo(-(first.bumpers!.front!.drop + live.bumpers!.front!.drop) * 0.5);
  expect(car.readReplayPose().bumpers).toEqual(live.bumpers);
  car.applyReplayPose(live);
  expect(mount.quaternion.angleTo(finish)).toBeLessThan(1e-6);
  car.resetPose(20, -12, Math.PI / 3);
  const settled = car.readReplayPose().bumpers;
  expect(settled!.front!.swing).toBe(0);
  car.setSpec({ ...car.spec, liveryColor: 0x112233 });
  expect(car.readReplayPose().bumpers).toEqual(settled);
  car.repair();
  expect(car.readReplayPose().bumpers).toEqual(before.bumpers);
  expect(mesh(car.group, "front_bumper").geometry).toBe(mesh(model.root, "front_bumper").geometry);
  car.dispose();
});

it("settles a garage preview using saved damage and leaves unrigged cars alone", () => {
  const model = fixture();
  const gallery = buildHeroMesh(STARTER_CAR, model);
  const damage = storedDamage({ ...intactBody(), bumperLost: true });
  dentPanels(gallery, contactDent(0, 0, 0, 0.9, 2.1, damage));
  const pose = bumperRig(gallery)!.capture();
  expect(pose.front!.loose).toBe(3);
  expect(pose.front!.drop).toBeGreaterThan(0);
  expect(pose.rear!.loose).toBe(0);
  disposeCarVisual(gallery, true);
  const car = vehicle({ ...model, root: new THREE.Group().add(mesh(model.root, "chassis").clone()) });
  car.damageCar(26, -0.7, 2.1);
  expect(car.readReplayPose().bumpers).toBeUndefined();
  car.dispose();
});
