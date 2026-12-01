import { expect, it } from "vitest";
import { DriftPractice, PRACTICE_LIMIT, PRACTICE_MIN_SECONDS, describePracticeAttempt } from "./drift-practice";

const point = (z: number, x = 0) => ({ x, z });
const line = [point(0), point(8), point(16), point(24), point(32)];
const clean = { dt: 0.2, controlled: false, clean: true };
const sliding = { ...clean, controlled: true };

it("coaches approach, hold, and exit, then reports a completed pass once", () => {
  const run = new DriftPractice(line);
  expect(PRACTICE_LIMIT).toBe(20);
  expect(run.phase).toBe("approach");
  expect(run.update(point(-4), point(-1), sliding)).toBeNull();
  expect(run.driftSeconds).toBe(0);
  expect(run.update(point(-1), point(0), clean)).toBeNull();
  expect(run.phase).toBe("hold");
  run.update(point(0), point(4), sliding);
  run.update(point(4), point(8), sliding);
  run.update(point(8), point(12), sliding);
  expect(run.driftSeconds).toBeCloseTo(PRACTICE_MIN_SECONDS);
  expect(run.phase).toBe("hold");
  run.update(point(12), point(19), clean);
  expect(run.phase).toBe("exit");
  expect(run.update(point(30), point(34), clean)).toBe("passed");
  expect(run.update(point(31), point(33), clean)).toBeNull();
});

it("prompts for the exit once a drift that started after the midpoint becomes long enough", () => {
  const run = new DriftPractice(line);
  run.update(point(-1), point(0), clean);
  run.update(point(15), point(17), clean);
  run.update(point(17), point(18), sliding);
  run.update(point(18), point(19), sliding);
  expect(run.phase).toBe("hold");
  run.update(point(19), point(20), sliding);
  expect(run.phase).toBe("exit");
});

it("ignores backwards and out-of-width crossings, including an exit without an entry", () => {
  const run = new DriftPractice(line);
  expect(run.update(point(2), point(-2), sliding)).toBeNull();
  expect(run.update(point(-2, 6.1), point(2, 6.1), sliding)).toBeNull();
  expect(run.update(point(30), point(34), sliding)).toBeNull();
  expect(run.phase).toBe("approach");
  expect(run.driftSeconds).toBe(0);
  run.update(point(-2, 5), point(2, 5), clean);
  expect(run.phase).toBe("hold");
  expect(run.update(point(34), point(30), clean)).toBeNull();
  expect(run.update(point(30, 7), point(34, 7), clean)).toBeNull();
  expect(run.update(point(30), point(34), clean)).toBe("missed-middle");
});

it("rejects a shortcut to the exit even after enough controlled drift", () => {
  const run = new DriftPractice(line);
  run.update(point(-1), point(0), clean);
  run.update(point(0), point(5), { ...sliding, dt: 0.8 });
  expect(run.update(point(30), point(34), clean)).toBe("missed-middle");
});

it("rejects contact or leaving the road after entering the sector", () => {
  const run = new DriftPractice(line);
  expect(run.update(point(-3), point(-1), { ...sliding, clean: false })).toBeNull();
  run.update(point(-1), point(0), clean);
  expect(run.update(point(0), point(1), { ...sliding, clean: false })).toBe("unclean");
  expect(run.driftSeconds).toBe(0);
  expect(run.update(point(31), point(33), clean)).toBeNull();
});

it("credits only the part of a step spent inside the sector", () => {
  const run = new DriftPractice(line);
  run.update(point(-1), point(1), sliding);
  expect(run.driftSeconds).toBeCloseTo(0.1);
  run.update(point(1), point(30), { ...sliding, dt: 0.4 });
  expect(run.update(point(30), point(40), sliding)).toBe("short-drift");
  expect(run.driftSeconds).toBeCloseTo(0.54);
});


it("explains a timeout in the current phase", () => {
  const approach = describePracticeAttempt("approach", "timeout");
  const hold = describePracticeAttempt("hold", "timeout");
  const exit = describePracticeAttempt("exit", "timeout");
  expect(approach.steps).toEqual(["retry", "waiting", "waiting"]);
  expect(hold.steps).toEqual(["done", "retry", "waiting"]);
  expect(exit.steps).toEqual(["done", "done", "retry"]);
  expect(approach.message).toMatch(/голубой линии/);
  expect(hold.message).toMatch(/розовым штрихам/);
  expect(exit.message).toMatch(/жёлтую линию/);
});

it("distinguishes a miss, off-road, and a clean completed exit", () => {
  expect(describePracticeAttempt("hold", "missed-middle").message).toMatch(/середина дуги/);
  expect(describePracticeAttempt("hold", "unclean", "off-road").message).toMatch(/Выезд с дороги/);
  expect(describePracticeAttempt("exit", "unclean", "contact").message).toMatch(/Касание/);
  expect(describePracticeAttempt("exit", "passed").steps).toEqual(["done", "done", "done"]);
});
