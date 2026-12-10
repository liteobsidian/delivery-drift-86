import { expect, it } from "vitest";
import { Car } from "../car";
import { DT, SEASON_STARTER_CAR } from "../config";
import { RoadSpatialIndex } from "../road-spatial-index";
import { roadSupportAt } from "../road-support";
import type { Traffic } from "../traffic";
import { COAST } from "../vehicle/drive-command";
import type { World } from "../world";
import { getStoryCard } from "./content/registry";
import { KRASNODAR_LAYOUT } from "./content/krasnodar/layout";
import { SeasonDriving } from "./season-driving";

const roads = new RoadSpatialIndex(KRASNODAR_LAYOUT);
const world = {
  isOnRoad: (x: number, z: number) => roads.covers(x, z),
  isCobble: () => false, puddleAt: () => null, collideBuildings: () => 0,
  rampHeightAt: () => 0, rampLaunchAt: () => null, knockStreetLamp: () => null, isOpenWater: () => false,
  roadSupportAt: (x: number, z: number, y: number, edges?: readonly string[]) =>
    roadSupportAt(KRASNODAR_LAYOUT.roads, x, z, y + 0.4, edges),
} as unknown as World;
const traffic = { update: () => 0 } as unknown as Traffic;

it.each([
  { mission: "K02", x: -15, z: -98, heading: 0, wrongWay: "k-avenue-signal" },
  { mission: "K02", x: -7, z: -68, heading: Math.PI, wrongWay: "k-avenue-signal" },
  { mission: "K02", x: -7, z: -98, heading: 0, wrongWay: undefined },
  { mission: "K02", x: -15, z: -68, heading: Math.PI, wrongWay: undefined },
  { mission: "K02", x: -15, z: -45, heading: 0, wrongWay: undefined },
  { mission: "K01", x: -15, z: -98, heading: 0, wrongWay: undefined },
])("checks actual forward movement against the authored K02 lanes ($mission, $x, $z, $heading)",
  ({ mission, x, z, heading, wrongWay }) => {
    const car = new Car(SEASON_STARTER_CAR);
    try {
      car.resetPose(x, z, heading);
      car.vel.copy(car.forwardVec).multiplyScalar(9);
      const step = new SeasonDriving().step(DT, COAST, car, world, traffic, () => true, () => {},
        getStoryCard(mission)?.route.wrongWayCorridor);
      expect(step.wrongWay).toBe(wrongWay);
      expect(step.afterMovement.center.z).not.toBe(z);
    } finally {
      car.dispose();
    }
  });
