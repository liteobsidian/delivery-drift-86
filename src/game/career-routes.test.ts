import { expect, it } from "vitest";
import { careerTimeAttackCourse, TOKYO_DELIVERY, TOKYO_DRIFT } from "./career-routes";
import { cityLayoutFor, isOnLayoutRoad } from "./map-layouts";
import { timeAttackCourse } from "./modes";
import { recordDetails, saveRecord } from "./retention";
import { mergeProfileData } from "./storage";
import { PORT_DELIVERIES, PORT_DELIVERY_START, PORT_DRIFT } from "./port-career";

function expectOnRoad(map: "tokyo" | "yokohama", points: readonly { x: number; z: number }[]) {
  const layout = cityLayoutFor(map);
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], to = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z)));
    for (let step = 0; step <= steps; step++) {
      const fraction = step / steps;
      expect(isOnLayoutRoad(layout, from.x + (to.x - from.x) * fraction, from.z + (to.z - from.z) * fraction)).toBe(true);
    }
  }
}

it("keeps the opening delivery and the marked drift approach on connected Tokyo streets", () => {
  for (const route of [TOKYO_DELIVERY, TOKYO_DRIFT]) {
    expectOnRoad("tokyo", [route.start, ...route.line]);
  }
  expect(TOKYO_DELIVERY.line.at(-1)).toEqual(TOKYO_DELIVERY.dest);
  expect(TOKYO_DRIFT.line.length).toBeGreaterThan(6);
});

it("gives the career final its own ordered named gates and a separate best time", () => {
  const course = careerTimeAttackCourse("tokyo");
  const free = timeAttackCourse("tokyo");
  expect(course.checkpoints).toHaveLength(5);
  expect(course.checkpointNames).toHaveLength(5);
  expect(course.checkpoints.at(-1)).toEqual(course.start);
  expect(course.checkpoints).not.toEqual(free.checkpoints);
  expect(course.checkpoints.every(({ x, z }) => isOnLayoutRoad(cityLayoutFor("tokyo"), x, z))).toBe(true);
  expect(careerTimeAttackCourse("spb")).toEqual(timeAttackCourse("spb"));

  const records: Record<string, number> = {};
  saveRecord(records, "tokyo", "time-attack", "ae86", 38);
  saveRecord(records, "tokyo", "time-attack", "ae86", 55, course.recordKey);
  saveRecord(records, "tokyo", "time-attack", "ae86", 58, course.recordKey);
  const key = `tokyo:${course.recordKey}:ae86`;
  expect(records).toEqual({ "tokyo:time-attack-course-v1:ae86": 38, [key]: 55 });
  expect(recordDetails(key)?.courseName).toBe(course.name);
  expect(recordDetails(`yokohama:${course.recordKey}:ae86`)).toBeUndefined();
  expect(mergeProfileData({ records }).records).toEqual(records);
});

it("builds two genuinely different port deliveries that reach the same pier", () => {
  const [wide, shortcut] = PORT_DELIVERIES;
  for (const route of PORT_DELIVERIES) {
    expectOnRoad("yokohama", [PORT_DELIVERY_START, ...route.line]);
    expect(route.line).toContainEqual(route.stops[0]);
  }
  expect(wide.stops.at(-1)).toEqual(shortcut.stops.at(-1));
  expect(wide.stops[0]).not.toEqual(shortcut.stops[0]);
  expect(shortcut.distance).toBeLessThan(wide.distance * 0.6);
  expect(shortcut.reward).toBeGreaterThan(wide.reward);
  expect(shortcut.timeLimit).toBeLessThan(wide.timeLimit);
  expectOnRoad("yokohama", [PORT_DRIFT.start, ...PORT_DRIFT.line]);
  const course = careerTimeAttackCourse("yokohama");
  expect(course.checkpointNames).toHaveLength(5);
  expect(course.checkpoints.at(-1)).toEqual(course.start);
  expect(course.checkpoints).not.toEqual(timeAttackCourse("yokohama").checkpoints);
  expect(course.checkpoints.every(({ x, z }) => isOnLayoutRoad(cityLayoutFor("yokohama"), x, z))).toBe(true);
  const key = `yokohama:${course.recordKey}:ae86`;
  expect(recordDetails(key)?.courseName).toBe(course.name);
  expect(recordDetails(`tokyo:${course.recordKey}:ae86`)).toBeUndefined();
});
