import { expect, it } from "vitest";
import { Car } from "../../car";
import { BuildingSpatialIndex } from "../../building-spatial-index";
import { generateCityBuildingSites } from "../../city-building-layout";
import { DT, SEASON_STARTER_CAR } from "../../config";
import type { CityLayout } from "../../map-layouts";
import { RaceLine } from "../../race/rivals";
import { RoadSpatialIndex } from "../../road-spatial-index";
import { COAST } from "../../vehicle/drive-command";
import { World } from "../../world";
import { KRASNODAR_LAYOUT } from "../content/krasnodar/layout";
import { SOCHI_LAYOUT } from "../content/sochi/layout";
import { KAZAN_LAYOUT } from "../content/kazan/layout";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
function driveCity(layout: CityLayout) {
  const fullLoop = layout.trafficRoutes[0].points;
  const start = fullLoop[0], second = fullLoop[1];
  const loop = start.x === fullLoop.at(-1)?.x && start.z === fullLoop.at(-1)?.z ? fullLoop.slice(0, -1) : fullLoop;
  const line = new RaceLine([...Array.from({ length: 28 }, () => loop).flat(), start]);
  const index = new RoadSpatialIndex(layout);
  const city = generateCityBuildingSites(layout, index);
  const world: World = Object.assign(Object.create(World.prototype), {
    layout, perimeter: layout.bounds, roadIndex: index, deckSites: [], puddles: [], cobbles: [], ramps: [],
    buildingIndex: new BuildingSpatialIndex(city.map(site => {
      const radius = Math.hypot(site.width, site.depth) / 2;
      return { minX: site.x - radius, maxX: site.x + radius, minZ: site.z - radius, maxZ: site.z + radius, topY: site.height,
        collisionRect: { x: site.x, z: site.z, width: site.width, depth: site.depth, rotation: site.rotation } };
    })),
  });
  const car = new Car(SEASON_STARTER_CAR);
  const heading = Math.atan2(second.x - start.x, second.z - start.z);
  car.resetPose(start.x, start.z, heading, world.roadSupportAt(start.x, start.z, Infinity)?.height);
  let edge = 0, distance = 0, offRoadTicks = 0, airborneTicks = 0, stopFrames = 0;
  let previous = start;
  for (let tick = 0; tick < 5 * 60 * 60; tick++) {
    const at = line.project(car.pos, Math.max(0, edge - 1), Math.min(line.points.length - 2, edge + 2));
    edge = at.index;
    const target = line.at(at.s + 3.3 + car.speed * 0.21);
    const aim = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading;
    const yaw = Math.atan2(Math.sin(aim), Math.cos(aim));
    const pace = Math.max(3, 10.1 - 13 * Math.abs(yaw));
    const frame = car.step(DT, {
      ...COAST, steer: -clamp(yaw * 2.85, -1, 1),
      throttle: clamp((pace - car.speed) * 0.41, 0, 1), brake: clamp((car.speed - pace) * 0.40, 0, 1),
    }, world);
    const { x, z } = car.pos;
    const step = Math.hypot(x - previous.x, z - previous.z);
    distance += step;
    stopFrames += Number(step < 0.01);
    offRoadTicks += Number(frame.offRoad);
    airborneTicks += Number(frame.airborne);
    previous = { x, z };
  }
  car.dispose();
  expect(Number.isFinite(distance)).toBe(true);
  expect(distance, `${layout.id}: edge ${edge}, off road ${offRoadTicks}, stopped ${stopFrames}`).toBeGreaterThan(1100);
  return { city: layout.id, distance: Math.round(distance), offRoadTicks, airborneTicks, stopFrames };
}

it.runIf(process.env.DD86_SOAK === "1")("steps the production car continuously for 15 minutes across three city layouts", () => {
  const measuredAt = performance.now();
  const cities = [KRASNODAR_LAYOUT, SOCHI_LAYOUT, KAZAN_LAYOUT].map(driveCity);
  console.log(JSON.stringify({ physicsTicks: 54_000, simulationSeconds: 900, wallMs: Math.round(performance.now() - measuredAt), cities }));
}, 30_000);
