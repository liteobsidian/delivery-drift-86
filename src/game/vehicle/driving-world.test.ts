import { expect, it } from "vitest";
import * as THREE from "three";
import { Car } from "../car";
import { CARS, DT, SEASON_STARTER_CAR, speedKmh } from "../config";
import { BuildingSpatialIndex } from "../building-spatial-index";
import { circleOrientedRectContact, generateCityBuildingSites } from "../city-building-layout";
import { K01_COBBLES, K01_ROUTE, KRASNODAR_LAYOUT } from "../missions/content/krasnodar/layout";
import { GateProgress } from "../missions/gates";
import { RoadSpatialIndex } from "../road-spatial-index";
import { roadSupportAt } from "../road-support";
import type { CarSpec } from "../types";
import { ContactEpisode, type ContactBody } from "./contacts";
import { COAST } from "./drive-command";
import { World } from "../world";

const flatRoad = {
  isOnRoad: () => true,
  isCobble: () => false,
  puddleAt: () => null,
  collideBuildings: () => 0,
  rampHeightAt: () => 0,
  rampLaunchAt: () => null,
} satisfies Parameters<Car["step"]>[2];

function stock(spec: CarSpec = SEASON_STARTER_CAR) {
  const car = new Car(spec);
  car.resetPose(0, 0, 0);
  return car;
}

it("runs the naturally aspirated 2107 at the stock calibration while retaining the legacy turbo", () => {
  const car = stock();
  const turbo = stock(CARS[0]);
  expect(car.spec.id).toBe(turbo.spec.id);
  const throttle = { ...COAST, throttle: 1 };
  let atHundred = 0;
  let previousZ = 0;
  for (let tick = 1; tick <= 2400; tick++) {
    car.step(DT, throttle, flatRoad);
    turbo.step(DT, throttle, flatRoad);
    if (!atHundred && speedKmh(car.speed) >= 100) atHundred = tick * DT;
    expect(car.pos.z).toBeGreaterThan(previousZ);
    previousZ = car.pos.z;
  }
  expect(atHundred).toBeGreaterThanOrEqual(5);
  expect(atHundred).toBeLessThanOrEqual(5.8);
  expect(speedKmh(car.speed)).toBe(150);
  expect(speedKmh(turbo.speed)).toBe(180);
  car.dispose();
  turbo.dispose();
});

it("adds 15–35% under braking on a wet surface and does not reverse at a stop", () => {
  const stop = (wet: boolean) => {
    const car = stock();
    car.vel.z = 60 / 5.4;
    const terrain = { ...flatRoad, puddleAt: () => wet ? { x: 0, z: 0, r: 99 } : null };
    for (let i = 0; i < 80; i++) car.step(DT, { ...COAST, brake: 1 }, terrain);
    expect(car.speed).toBe(0);
    const distance = car.pos.z;
    car.dispose();
    return distance;
  };
  const dry = stop(false), wet = stop(true);
  const ratio = wet / dry;
  expect(ratio).toBeGreaterThanOrEqual(1.15);
  expect(ratio).toBeLessThanOrEqual(1.35);
});

it("backs up briskly from rest and keeps the reverse speed limit", () => {
  const car = stock();
  const reverse = { ...COAST, reverse: 1 };
  try {
    for (let tick = 0; tick < 60; tick++) car.step(DT, reverse, flatRoad);
    expect(car.pos.z).toBeLessThan(0);
    expect(speedKmh(car.vel.length())).toBeGreaterThan(20);
    for (let tick = 0; tick < 600; tick++) car.step(DT, reverse, flatRoad);
    expect(speedKmh(car.vel.length())).toBe(speedKmh(car.spec.topSpeed * 0.5));
  } finally { car.dispose(); }
});

it("replays the same buffered tick commands at 30 and 60 render frames per second", () => {
  const sample = (fps: number) => {
    const car = stock();
    let acc = 0, tick = 0;
    for (let frame = 0; frame < 10 * fps; frame++) {
      acc += 1 / fps;
      while (acc >= DT) {
        const steer = tick < 100 ? 0 : Math.sin(tick / 24) * 0.6;
        car.step(DT, { ...COAST, throttle: tick < 450 ? 1 : 0, steer, handbrake: tick > 120 && tick < 150 }, flatRoad);
        tick++;
        acc -= DT;
      }
    }
    const result = { tick, x: car.pos.x, z: car.pos.z, heading: car.heading };
    car.dispose();
    return result;
  };
  expect(sample(30)).toEqual(sample(60));
});

it("uses body elevation to clear a low rail, collide with a facade and ground an airborne shadow", () => {
  const rail = { minX: -2, maxX: 2, minZ: -0.5, maxZ: 0.5, topY: 0.7 };
  const facade = { minX: -2, maxX: 2, minZ: 1.5, maxZ: 2.5, topY: 7 };
  const index = new BuildingSpatialIndex([rail, facade]);
  const carRadius = 0.6;
  expect(index.resolve([0], new THREE.Vector3(0, 0, -0.9), carRadius, new THREE.Vector3(0, 0, 9), 1.1)).toBe(0);
  expect(index.resolve([1], new THREE.Vector3(0, 0, 1), carRadius, new THREE.Vector3(0, 0, 9), 1.1)).toBe(9);
  const car = stock();
  const blob = new THREE.Object3D();
  blob.name = "blob-shadow";
  car.group.add(blob);
  car.resetPose(0, 0, 0, 3);
  car.step(DT, COAST, { ...flatRoad, surfaceHeightAt: () => 0, shadowHeightAt: () => 0 });
  expect(car.airY).toBeGreaterThan(2);
  expect(blob.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(0.02);
  car.dispose();
});

function contactBody(z0: number, z1: number, speed: number, y = 0): ContactBody {
  return {
    previous: { x: 0, y, z: z0 }, position: { x: 0, y, z: z1 }, velocity: { x: 0, z: speed },
    forward: { x: 0, z: 1 }, height: 1.5, halfWidth: 0.9, halfLength: 2, mass: 1,
  };
}

it("detects swept head-on impacts, exchanges impulses and reports damage once per episode", () => {
  const a = contactBody(-8, 8, 38), b = contactBody(8, -8, -38);
  const pair = new ContactEpisode();
  const impact = pair.resolve(a, b)!;
  expect(impact).toMatchObject({ firstImpact: true, closingSpeed: 76, fraction: 0.375 });
  expect(a.velocity.z).toBeLessThan(0);
  expect(b.velocity.z).toBeGreaterThan(0);
  expect(a.position.z).toBeLessThan(b.position.z);
  const c = contactBody(-8, 8, 38), d = contactBody(8, -8, -38);
  expect(pair.resolve(d, c)?.firstImpact).toBe(false);
  expect(d.position).toEqual(b.position);
  expect(c.position).toEqual(a.position);
  expect(d.velocity).toEqual(b.velocity);
  expect(c.velocity).toEqual(a.velocity);
  expect(pair.resolve(contactBody(-8, 8, 38, 4), contactBody(8, -8, -38))).toBeNull();
});

it.each(K01_ROUTE.routes.map(route => ({ route, branch: route[1].id })))("drives the $branch branch in a stock 2107", ({ route }) => {
  const roads = new RoadSpatialIndex(KRASNODAR_LAYOUT);
  const sites = generateCityBuildingSites(KRASNODAR_LAYOUT, roads);
  const obstacles = [...sites, ...KRASNODAR_LAYOUT.landmarks];
  const terrain = {
    ...flatRoad,
    isOnRoad: (x: number, z: number) => roads.covers(x, z),
    isCobble: (x: number, z: number) => Math.abs(x - K01_COBBLES.x) <= K01_COBBLES.w / 2
      && Math.abs(z - K01_COBBLES.z) <= K01_COBBLES.h / 2,
    collideBuildings: (pos: THREE.Vector3, radius: number) =>
      obstacles.some(site => Math.abs(pos.x - site.x) < 28 && Math.abs(pos.z - site.z) < 28
        && circleOrientedRectContact(pos.x, pos.z, radius, site)) ? 10 : 0,
  };
  // Exercise the same motion and collision query as a World without constructing WebGL assets.
  const realTerrain = { ...terrain, moveAgainstBuildings: World.prototype.moveAgainstBuildings };
  const car = stock();
  car.resetPose(K01_ROUTE.spawn.x, K01_ROUTE.spawn.z, K01_ROUTE.spawn.heading);
  const progress = new GateProgress(K01_ROUTE.gates, K01_ROUTE.firstGates);
  const line = route.flatMap((road, i) => i ? road.points.slice(1) : road.points).slice(1);
  line.splice(line.findIndex(point => point.x === -96 && point.z === 111), line.length, K01_ROUTE.bay);
  const bay = K01_ROUTE.bay;
  let waypoint = 0, offRoad = 0, impacts = 0, ticksInBay = 0;
  let tick = 0;
  for (; tick < 75 * 60 && ticksInBay < 42; tick++) {
    const target = line[waypoint];
    const distance = Math.hypot(target.x - car.pos.x, target.z - car.pos.z);
    const final = waypoint === line.length - 1;
    const heading = Math.atan2(target.x - car.pos.x, target.z - car.pos.z);
    const headingError = Math.atan2(Math.sin(heading - car.heading), Math.cos(heading - car.heading));
    const maxSpeed = final ? Math.min(7, Math.max(0, (distance - 0.9) * 2)) : distance < 15 ? 6.4 : 11.6;
    const steer = THREE.MathUtils.clamp(-headingError * 2.5, -1, 1);
    const inside = final && distance < 1.5;
    const res = car.step(DT, {
      ...COAST, steer: inside ? 0 : steer, throttle: inside ? 0 : THREE.MathUtils.clamp((maxSpeed - car.speed) * 0.8, 0, 1),
      brake: inside ? 1 : THREE.MathUtils.clamp((car.speed - maxSpeed) * 0.8, 0, 1),
    }, realTerrain);
    impacts += res.impact ? 1 : 0;
    offRoad += res.offRoad ? 1 : 0;
    if (!final && distance < 4) waypoint++;
    if (res.motion) progress.advance(res.motion.from, res.motion.to, {
      tick, kind: "drive",
      supportAt: (point, edges) => roadSupportAt(route, point.x, point.z, point.y + 0.4, edges),
    });
    ticksInBay = Math.hypot(bay.x - car.pos.x, bay.z - car.pos.z) <= bay.radius && car.vel.length() <= 1 && progress.complete ? ticksInBay + 1 : 0;
  }
  expect({ waypoint, offRoad, impacts, remaining: progress.nextGateIds, ticksInBay }).toMatchObject({
    offRoad: 0, impacts: 0, remaining: [], ticksInBay: 42,
  });
  car.dispose();
});
