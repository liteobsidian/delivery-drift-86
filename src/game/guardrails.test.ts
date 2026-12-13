import * as THREE from "three";
import { expect, it } from "vitest";
import { Car } from "./car";
import { DT, SEASON_STARTER_CAR } from "./config";
import { World } from "./world";
import { SOCHI_LAYOUT, SOCHI_ROADS } from "./missions/content/sochi/layout";
import { BuildingSpatialIndex } from "./building-spatial-index";
import { RoadSpatialIndex } from "./road-spatial-index";
import { COAST } from "./vehicle/drive-command";
import { buildElevatedRoads } from "./elevated-road-visuals";
import { deck, deckHeight } from "./deck";

function terrain(): World {
  return Object.assign(Object.create(World.prototype), {
    layout: SOCHI_LAYOUT,
    perimeter: SOCHI_LAYOUT.bounds,
    roadIndex: new RoadSpatialIndex(SOCHI_LAYOUT),
    buildingIndex: new BuildingSpatialIndex([]),
    puddles: [],
    ramps: [],
    cobbles: [],
    lights: [],
  });
}

it("matches the rendered surface on both sides of each elevated bend", () => {
  const world = terrain();
  const road = SOCHI_ROADS.sprint;
  const mesh = buildElevatedRoads([road], new THREE.MeshBasicMaterial(), 512).getObjectByName("road-decks")!;
  for (const { a, b, c } of deck(road).faces) {
    if (!(a.y || b.y || c.y)) continue;
    const x = (a.x + b.x + c.x) / 3,
      z = (a.z + b.z + c.z) / 3;
    const hit = new THREE.Raycaster(new THREE.Vector3(x, 25, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0];
    expect(world.roadSupportAt(x, z, Infinity, [road.id])!.height + 0.022).toBeCloseTo(hit.point.y, 4);
  }
});

it("keeps a shallow hit on the terrace, tears an opening on a hard impact and wrecks the falling car", () => {
  const world = terrain();
  const car = new Car(SEASON_STARTER_CAR);
  const drive = (speed: number) => {
    car.resetPose(80, -56, 0, 7.2);
    car.vel.z = speed;
    for (let i = 0; i < 78 && car.hp > 0; i++) car.step(DT, COAST, world);
  };
  drive(10);
  expect(car.hp).toBe(100);
  expect(car.pos.z).toBeLessThan(-50);
  expect(car.airY).toBeCloseTo(7.2);
  drive(27);
  expect(car.hp).toBe(0);
  expect(car.replayAirborne).toBe(true);
  world.guardrails.update(0.6);
  car.repair();
  world.guardrails.reset();
  drive(9);
  expect(car.pos.z).toBeLessThan(-50);
  car.dispose();
});

it("allows a real underpass and blocks the adjacent solid embankment from below", () => {
  const world = terrain();
  const vel = new THREE.Vector3(0, 0, 18);
  const under = new THREE.Vector3(-15, 0, -57);
  world.moveAgainstBuildings(under, vel, 1.5, 0, 0, 0.72);
  expect(under.z).toBeGreaterThan(-45);
  const tunnel = SOCHI_ROADS.underpass.points;
  for (let i = 2; i < tunnel.length - 1; i++) {
    const start = tunnel[i],
      end = tunnel[i + 1];
    const pos = new THREE.Vector3(start.x, 0, start.z);
    const v = new THREE.Vector3(end.x - start.x, 0, end.z - start.z);
    world.moveAgainstBuildings(pos, v, 1.5, 0, 0, 1);
    expect(pos.distanceTo(new THREE.Vector3(end.x, 0, end.z))).toBeLessThan(0.01);
  }
  // Trying to turn into the solid ramp from inside the tunnel must hit the abutment.
  const inside = new THREE.Vector3(-15, 0, -72);
  world.moveAgainstBuildings(inside, new THREE.Vector3(32, 0, 0), 1.5, 0, 0, 1.25);
  expect(inside.x).toBeLessThan(8);
  const wall = new THREE.Vector3(-43, 0, -72);
  world.moveAgainstBuildings(wall, vel, 1.5, 0, 0, 1.3);
  expect(wall.z).toBeLessThan(-62);
});

it("keeps every Sochi junction flush across both carriageways except the tunnel", () => {
  const { roads, bounds } = SOCHI_LAYOUT;
  let crossings = 0;
  for (let x = bounds.minX; x <= bounds.maxX; x += 0.5)
    for (let z = bounds.minZ; z <= bounds.maxZ; z += 0.5) {
      let first: number | undefined;
      for (const road of roads) {
        const y = deckHeight(road, x, z);
        if (y === undefined) continue;
        if (first === undefined) first = y;
        else {
          const gap = Math.abs(first - y);
          if (gap > 1e-5) {
            if (gap < 7 || deckHeight(SOCHI_ROADS.underpass, x, z) === undefined)
              throw Error(`${road.id} near ${x},${z} has a ${gap} m step`);
            crossings++;
          }
        }
      }
    }
  expect(crossings).toBeGreaterThan(0);
});

it("tracks the deck at speed in both directions including the inside of bends", () => {
  const world = terrain();
  for (const road of SOCHI_LAYOUT.roads)
    for (const reverse of [false, true])
      for (const offset of [-0.78, -0.47, 0, 0.47, 0.78]) {
        const path = deck(road).sections.map((row) => {
          const c = row[1],
            side = row[offset < 0 ? 0 : 2];
          return { x: c.x + (side.x - c.x) * Math.abs(offset), z: c.z + (side.z - c.z) * Math.abs(offset), y: c.y };
        });
        if (reverse) path.reverse();
        let height = path[0].y;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.05);
          for (let j = 1; j <= steps; j++) {
            const x = a.x + ((b.x - a.x) * j) / steps,
              z = a.z + ((b.z - a.z) * j) / steps;
            const actual = world.surfaceHeightAt(x, z, height);
            const deckY = deckHeight(road, x, z);
            if (deckY === undefined || Math.abs(actual - deckY) > 1e-5 || Math.abs(actual - height) > 0.4)
              throw Error(`${road.id} at ${x},${z} moved from ${height} to ${actual} on deck ${deckY}`);
            height = actual;
          }
        }
      }
});

it("does not wreck a car on an isolated missing support sample", () => {
  const world = terrain(),
    car = new Car(SEASON_STARTER_CAR);
  car.resetPose(80, -56, 0, 7.2);
  world.surfaceHeightAt = () => 0;
  car.step(DT, COAST, world);
  expect(car.hp).toBe(100);
  car.dispose();
});
