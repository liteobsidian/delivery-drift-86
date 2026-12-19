import { expect, it } from "vitest";
import { inspectionFocalLength, InspectionMotion } from "./showroom-camera";

it("eases in by elapsed time and retargets from the current shot", () => {
  const sample = (fps: number) => {
    const motion = new InspectionMotion();
    for (let i = 0; i < fps / 2; i++) motion.advance("engine", 1 / fps, true);
    return motion;
  };
  const motion = sample(10);
  const before = { ...motion.view };
  const fast = sample(60);
  expect(before.yaw).toBeCloseTo(fast.view.yaw);
  expect(before.range).toBeCloseTo(fast.view.range);
  motion.advance("rims", 0, true);
  expect(motion.view).toEqual(before);
  expect(motion.advance("rims", 1, true)).toBe(0);
  expect(motion.view.yaw).toBeGreaterThan(before.yaw);
  expect(motion.view.eye).toBeLessThan(before.eye);
  expect(motion.view.range).toBeLessThan(before.range);
  expect(motion.moving("rims")).toBe(false);
});

it("limits a flick, settles at the same heading across frame rates and stops on new input", () => {
  const coast = (fps: number) => {
    const motion = new InspectionMotion();
    motion.advance("cars", 1, true);
    motion.release(-20);
    let turn = 0;
    for (let i = 0; i < fps; i++) turn += motion.advance("cars", 1 / fps, true);
    expect(motion.moving("cars")).toBe(false);
    motion.release(3);
    motion.stop();
    expect(motion.advance("cars", .1, true)).toBe(0);
    return turn;
  };
  const turn = coast(15);
  expect(turn).toBeLessThan(0);
  expect(turn).toBeGreaterThan(-.5);
  expect(turn).toBeCloseTo(coast(60));
});

it("suppresses the entrance, tab travel and residual spin with reduced motion", () => {
  const motion = new InspectionMotion();
  const still = { ...motion.view };
  motion.advance("engine", .2, false);
  motion.advance("tires", .3, false);
  motion.release(3);
  expect(motion.advance("tires", .1, false)).toBe(0);
  expect(motion.view).toEqual(still);
  expect(motion.moving("tires")).toBe(false);
});

it.each([[260, 96], [250, 160]])("fits every heading in a %i × %i opening on 480 × 270", (width, height) => {
  const radius = Math.hypot(2.4, 1.05), tall = 1.55;
  const focal = inspectionFocalLength(width, height, radius, tall);
  const motion = new InspectionMotion();
  let maxWidth = 0, maxHeight = 0;
  for (const part of ["cars", "engine", "tires", "suspension", "mounts", "body", "appearance", "rims", "engine"] as const) {
    for (let i = 0; i < 12; i++) {
      motion.advance(part, 1 / 15, true);
      const { range, eye, lead } = motion.view;
      // Tangents to the turning circle bound the projected width at any yaw.
      maxWidth = Math.max(maxWidth, 2 * (focal / Math.sqrt(range ** 2 - 1) + width * Math.abs(lead)));
      const bottom = eye / (range - 1);
      const top = (eye - 1) / (range + (eye > 1 ? 1 : -1));
      maxHeight = Math.max(maxHeight, (bottom - top) * tall * focal / radius);
    }
  }
  expect(maxWidth).toBeGreaterThan(width * .7);
  expect(maxWidth).toBeLessThan(width);
  expect(maxHeight).toBeGreaterThan(height * .5);
  expect(maxHeight).toBeLessThan(height);
});
