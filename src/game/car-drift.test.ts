import { expect, it } from "vitest";
import { Car } from "./car";
import { DT, SEASON_STARTER_CAR } from "./config";
import { COAST } from "./vehicle/drive-command";

const flatRoad = {
  isOnRoad: () => true,
  isCobble: () => false,
  puddleAt: () => null,
  collideBuildings: () => 0,
  rampHeightAt: () => 0,
  rampLaunchAt: () => null,
} satisfies Parameters<Car["step"]>[2];

const RADIANS_PER_DEGREE = Math.PI / 180;

function slide(side: number, steer: number) {
  const car = new Car(SEASON_STARTER_CAR);
  const initialHeading = side * 55 * RADIANS_PER_DEGREE;
  try {
    car.resetPose(0, 0, initialHeading);
    car.vel.set(0, 0, 18);
    let slip = 55;
    let peakSlip = slip;
    for (let tick = 0; tick < 24; tick++) {
      car.step(DT, { ...COAST, steer, throttle: 0.6, handbrake: true }, flatRoad);
      const headingError = car.heading - Math.atan2(car.vel.x, car.vel.z);
      slip = Math.atan2(Math.sin(headingError), Math.cos(headingError)) / RADIANS_PER_DEGREE;
      peakSlip = Math.max(peakSlip, Math.abs(slip));
    }
    return { peakSlip, slip, speed: car.vel.length() };
  } finally {
    car.dispose();
  }
}

it.each([-1, 1])("limits tighter steering at a large drift angle on side %s", side => {
  const result = slide(side, -side);
  expect(result.peakSlip).toBeLessThan(70);
  expect(Math.abs(result.slip)).toBeGreaterThan(35);
});

it.each([-1, 1])("preserves countersteer at a large drift angle on side %s", side => {
  const result = slide(side, side);
  expect(Math.abs(result.slip)).toBeLessThan(8);
  expect(result.speed).toBeGreaterThan(12);
});

it("retains momentum in a powered tandem drift and still slows when coasting", () => {
  const entrySpeed = 20;
  const sampleSlide = (throttle: number, tandemAssist: boolean) => {
    const car = new Car(SEASON_STARTER_CAR);
    try {
      car.resetPose(0, 0, 45 * RADIANS_PER_DEGREE);
      car.vel.set(0, 0, entrySpeed);
      for (let tick = 0; tick < 24; tick++) {
        car.step(DT, { ...COAST, throttle, handbrake: true }, flatRoad, tandemAssist);
      }
      const slip = (car.heading - Math.atan2(car.vel.x, car.vel.z)) / RADIANS_PER_DEGREE;
      return { speed: car.vel.length(), slip };
    } finally {
      car.dispose();
    }
  };

  const unassisted = sampleSlide(1, false);
  const powered = sampleSlide(1, true);
  const coasting = sampleSlide(0, true);
  expect(powered.speed).toBeGreaterThan(entrySpeed * 0.9);
  expect(powered.speed).toBeGreaterThan(unassisted.speed + 1.5);
  expect(powered.slip).toBeGreaterThan(20);
  expect(coasting.speed).toBeLessThan(entrySpeed * 0.85);
});
