import { expect, it } from "vitest";
import { handbrakeGrip } from "./handling";

it("loosens the rear immediately and restores grip progressively on release", () => {
  const loose = handbrakeGrip(1, true, 1 / 60);
  expect(loose).toBeCloseTo(0.16);
  const first = handbrakeGrip(loose, false, 1 / 60);
  expect(first).toBeGreaterThan(loose);
  expect(first).toBeLessThan(0.3);
  expect(handbrakeGrip(first, true, 1 / 60)).toBe(loose);
  expect(handbrakeGrip(loose, false, 0.18)).toBe(1);
  expect(handbrakeGrip(1, false, 1 / 60)).toBe(1);
});
