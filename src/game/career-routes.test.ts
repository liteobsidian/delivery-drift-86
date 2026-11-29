import { expect, it } from "vitest";
import { careerTimeAttackCourse, TOKYO_DELIVERY, TOKYO_DRIFT } from "./career-routes";
import { cityLayoutFor, isOnLayoutRoad } from "./map-layouts";
import { timeAttackCourse } from "./modes";
import { recordDetails, saveRecord } from "./retention";
import { mergeProfileData } from "./storage";

it("keeps the opening delivery and the marked drift approach on connected Tokyo streets", () => {
  const layout = cityLayoutFor("tokyo");
  for (const route of [TOKYO_DELIVERY, TOKYO_DRIFT]) {
    const points = [route.start, ...route.line];
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1], to = points[i];
      const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z));
      for (let step = 0; step <= steps; step++) {
        const fraction = step / steps;
        expect(isOnLayoutRoad(layout, from.x + (to.x - from.x) * fraction, from.z + (to.z - from.z) * fraction)).toBe(true);
      }
    }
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
  expect(careerTimeAttackCourse("yokohama")).toEqual(timeAttackCourse("yokohama"));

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
