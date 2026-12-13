import { expect, it } from "vitest";
import * as THREE from "three";
import { Car } from "./car";
import { DT, SEASON_STARTER_CAR } from "./config";
import { PUBLISHED_CONTENT } from "./missions/content/registry";
import { RoadSpatialIndex } from "./road-spatial-index";
import { Roadworks, streetObjects } from "./roadworks";
import { stuntRamps } from "./ramps";
import { World } from "./world";
import { COAST } from "./vehicle/drive-command";
import { contactDent, dentPanels } from "./vehicle/dents";

for (const { layout } of PUBLISHED_CONTENT) {
  it(`keeps the normal line open and supports an optional jump in ${layout.id}`, () => {
    const ramps = stuntRamps(layout.roads);
    const roads = new RoadSpatialIndex(layout);
    expect(ramps).toHaveLength(1);
    const ramp = ramps[0];
    const objects = streetObjects(layout, roads, ramps);
    expect(objects.length).toBeGreaterThan(0);
    for (const item of objects) {
      expect(roads.covers(item.x, item.z)).toBe(true);
      expect(Math.hypot(item.x - ramp.x, item.z - ramp.z)).toBeGreaterThanOrEqual(8);
    }
    const world = Object.assign(Object.create(World.prototype) as World, {
      ramps,
      isOnRoad: () => true,
      isCobble: () => false,
      puddleAt: () => null,
      collideBuildings: () => 0,
      moveAgainstBuildings: undefined,
      surfaceHeightAt: undefined,
      shadowHeightAt: undefined,
    });
    const car = new Car(SEASON_STARTER_CAR);
    for (const offset of [0, 4]) {
      car.resetPose(
        ramp.x - ramp.dx * 7 - ramp.dz * offset,
        ramp.z - ramp.dz * 7 + ramp.dx * offset,
        Math.atan2(ramp.dx, ramp.dz),
      );
      car.vel.set(ramp.dx * 18, 0, ramp.dz * 18);
      let peak = 0,
        landings = 0;
      for (let j = 0; j < 110; j++) {
        const res = car.step(DT, COAST, world);
        peak = Math.max(peak, car.airY);
        if (res.landing) landings++;
      }
      expect(landings).toBe(offset ? 0 : 1);
      expect(peak).toBeGreaterThanOrEqual(offset ? 0 : 2);
    }
    car.dispose();
  });
}

it("knocks a barrier away once, clears it in the air and restores it on restart", () => {
  const works = new Roadworks([{ x: 0, z: 0, yaw: 0, barrier: true, hit: false }]);
  const car = new Car(SEASON_STARTER_CAR);
  car.resetPose(0, 3, 0);
  car.vel.z = 24;
  car.airY = 2;
  expect(works.strike(car, 0, -3)).toBeUndefined();
  car.airY = 0;
  expect(works.strike(car, 0, -3)?.hit).toBe(true);
  const hp = car.hp;
  expect(hp).toBeLessThan(100);
  expect(car.vel.z).toBeLessThan(24);
  for (let i = 0; i < 180; i++) works.update(DT);
  expect(works.strike(car, 0, -3)).toBeUndefined();
  expect(car.hp).toBe(hp);
  works.reset();
  expect(works.strike(car, 0, -3)?.hit).toBe(true);
  car.dispose();
});

it("crumples the struck end in the vehicle frame and preserves the source and far end", () => {
  const root = new THREE.Group();
  const original = new THREE.BoxGeometry(1, 0.5, 2, 4, 2, 8);
  const car = new THREE.Mesh(original);
  car.scale.setScalar(2);
  car.position.y = 0.6;
  root.add(car);
  dentPanels(root, contactDent(Math.PI / 2, 1, 0, 1, 2, 18));
  expect(car.geometry).not.toBe(original);
  expect(car.geometry.boundingBox!.min.z).toBe(-1);
  const before = original.getAttribute("position"),
    after = car.geometry.getAttribute("position");
  const delta = Array.from({ length: before.count }, (_, i) => after.getZ(i) - before.getZ(i));
  expect(Math.max(...delta)).toBeGreaterThan(0.04);
  expect(Math.min(...delta)).toBe(0);
});
