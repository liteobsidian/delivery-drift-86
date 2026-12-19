import { expect, it } from "vitest";
import { Car } from "./car";
import { CARS, DT, speedKmh, STARTER_CAR, timeTo100 } from "./config";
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
  const car = new Car(STARTER_CAR);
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
  const car = new Car(STARTER_CAR);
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

it.each(CARS)("reaches the calibrated 0–100 time and top speed in the $name", (spec) => {
  const car = new Car(spec);
  try {
    const throttle = { ...idle, throttle: 1 };
    const hundred = spec.topSpeed * 100 / speedKmh(spec.topSpeed);
    let sprint = 0;
    for (let tick = 1; tick <= 2400; tick++) {
      car.step(DT, throttle, flatRoad);
      if (sprint === 0 && car.speed >= hundred) sprint = tick * DT;
    }
    expect(sprint).toBeCloseTo(timeTo100(spec), 1);
    expect(speedKmh(car.speed)).toBe(speedKmh(spec.topSpeed));
  } finally {
    car.dispose();
  }
});

it("engages nitro only with forward traction on the ground", () => {
  const car = new Car(STARTER_CAR);
  const boost = { ...idle, nitro: true, throttle: 1 };
  try {
    car.resetPose(0, 0, 0);
    car.vel.copy(car.forwardVec).multiplyScalar(-4);
    car.step(DT, boost, flatRoad);
    expect(car.boosting).toBe(false);
    car.resetPose(0, 0, 0, 2);
    const road = { ...flatRoad, surfaceHeightAt: () => 0 };
    car.step(DT, idle, road);
    expect(car.step(DT, boost, road).airborne).toBe(true);
    expect(car.boosting).toBe(false);
    car.resetPose(0, 0, 0);
    car.step(DT, boost, road);
    expect(car.boosting).toBe(true);
  } finally {
    car.dispose();
  }
});
