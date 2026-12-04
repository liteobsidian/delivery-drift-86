import { scaleMoney } from "./economy";
import { expect, it } from "vitest";
import { driftLinkTime, driftTip, isControlledDrift } from "./drift-pay";

it("requires steering, handbrake and real sideways travel on the ground", () => {
  expect(isControlledDrift(true, -0.6, 5, 14, true)).toBe(true);
  expect(isControlledDrift(true, 0, 5, 14, true)).toBe(false);
  expect(isControlledDrift(true, 0.6, 1, 14, true)).toBe(false);
  expect(isControlledDrift(false, 0.6, 5, 14, true)).toBe(false);
  expect(isControlledDrift(true, 0.6, 5, 14, false)).toBe(false);
  expect(isControlledDrift(true, 0.6, 5, 0, true)).toBe(false);
});
it("pays in proportion to accumulated slide time, including fractions", () => {
  expect([0, 0.2, 1, 3, 10].map(driftTip)).toEqual([0, 7, 35, 105, 350].map(scaleMoney));
});

it("lets an established slide carry a combo briefly through a handbrake release", () => {
  const held = driftLinkTime(0, true, true, 6, 14, true, 1 / 60);
  expect(held).toBeCloseTo(0.18);
  const transition = driftLinkTime(held, false, false, 5.5, 14, true, 0.1);
  expect(transition).toBeCloseTo(0.08);
  expect(driftLinkTime(transition, false, false, 6, 14, true, 0.1)).toBe(0);
  expect(driftLinkTime(0, false, false, 6, 14, true, 1 / 60)).toBe(0);
});

it("cancels a link on impact, in the air, or when the car stops sliding forward", () => {
  expect(driftLinkTime(0.18, false, false, 6, 14, false, 1 / 60)).toBe(0);
  expect(driftLinkTime(0.18, false, false, 1, 14, true, 1 / 60)).toBe(0);
  expect(driftLinkTime(0.18, false, false, 6, -14, true, 1 / 60)).toBe(0);
  expect(driftLinkTime(0.18, false, false, 5.5, 40, true, 1 / 60)).toBe(0);
});
