import { expect, it } from "vitest";
import { Car } from "./car";
import { CARS, DT } from "./config";
import type { InputState } from "./input";

const flatRoad = {
  isOnRoad: () => true,
  isCobble: () => false,
  puddleAt: () => null,
  collideBuildings: () => 0,
  rampHeightAt: () => 0,
  rampLaunchAt: () => null,
} satisfies Parameters<Car["step"]>[2];

const idle: InputState = {
  steer: 0, throttle: 0, brake: 0, reverse: 0, handbrake: false, nitro: false,
};

it.each([12, 20, 28, -5, 0.05, -0.05])("stops from longitudinal speed %s without changing direction", (entrySpeed) => {
  const car = new Car(CARS[0]);
  try {
    car.resetPose(0, 0, 0);
    car.vel.copy(car.forwardVec).multiplyScalar(entrySpeed);
    for (let tick = 0; tick < 130; tick++) {
      car.step(DT, { ...idle, brake: 1 }, flatRoad);
      expect(car.speed * Math.sign(entrySpeed)).toBeGreaterThanOrEqual(0);
    }
    expect(car.speed).toBe(0);
  } finally {
    car.dispose();
  }
});

it("accelerates backward on a reverse command after braking to a stop", () => {
  const car = new Car(CARS[0]);
  try {
    car.resetPose(0, 0, 0);
    car.vel.copy(car.forwardVec).multiplyScalar(15);
    for (let tick = 0; tick < 60; tick++) car.step(DT, { ...idle, brake: 1 }, flatRoad);
    expect(car.speed).toBe(0);
    car.step(DT, { ...idle, reverse: 1, brake: 1 }, flatRoad);
    expect(car.speed).toBeLessThan(0);
  } finally {
    car.dispose();
  }
});
