import { expect, it } from "vitest";
import { Car } from "./car";
import { BuildingSpatialIndex } from "./building-spatial-index";
import { DT, SEASON_STARTER_CAR } from "./config";
import { isControlledDrift } from "./drift-pay";
import { KRASNODAR_LAYOUT } from "./missions/content/krasnodar/layout";
import { RoadSpatialIndex } from "./road-spatial-index";
import { World } from "./world";
import { TIMUR_LESSONS, practiceForSeasonResult, schoolDriver, SCHOOL_FOLLOW, SCHOOL_LEAD, SCHOOL_FINISH, type TimurLessonId } from "./timur-school";
import { DriftPractice } from "./drift-practice";

it("offers four distinct lessons and a matching issue from a failed season receipt", () => {
  expect(Object.keys(TIMUR_LESSONS)).toEqual(["breakaway", "hold", "transition", "follow"]);
  expect(new Set(Object.values(TIMUR_LESSONS).map(lesson => lesson.minSeconds)).size).toBeGreaterThan(1);
  expect(practiceForSeasonResult("delivery", "cargo-integrity")).toBe("breakaway");
  expect(practiceForSeasonResult("tandem", "transition")).toBe("transition");
  expect(practiceForSeasonResult("tandem", "lost")).toBe("follow");
});

it("requires both directions for a training transition and checks distance in the follow lesson", () => {
  const line = [{ x: 0, z: 0 }, { x: 0, z: 10 }, { x: 0, z: 20 }];
  const cross = (school: DriftPractice, secondDirection: number, following = false) => {
    school.update({ x: 0, z: -1 }, { x: 0, z: 2 }, { dt: 1, clean: true, controlled: true, direction: 1, following });
    return school.update({ x: 0, z: 2 }, { x: 0, z: 24 }, { dt: 1, clean: true, controlled: true, direction: secondDirection, following });
  };
  expect(cross(new DriftPractice(line, { oppositeDirections: true }), 1)).toBe("no-transition");
  expect(cross(new DriftPractice(line, { oppositeDirections: true }), -1)).toBe("passed");
  expect(cross(new DriftPractice(line, { followLead: true }), 1)).toBe("lead-gap");
  expect(cross(new DriftPractice(line, { followLead: true }), 1, true)).toBe("passed");
});

it.each(Object.keys(TIMUR_LESSONS) as TimurLessonId[])("runs the %s demonstration by physical controls", id => {
  const { course, minSeconds, timeLimit } = TIMUR_LESSONS[id];
  const following = id === "follow";
  const car = new Car(SEASON_STARTER_CAR);
  const lead = following ? new Car(SEASON_STARTER_CAR) : undefined;
  const start = following ? SCHOOL_FOLLOW : course.start;
  car.resetPose(start.x, start.z, start.heading);
  if (lead) lead.resetPose(SCHOOL_LEAD.x, SCHOOL_LEAD.z, SCHOOL_LEAD.heading);
  const leader = schoolDriver(false);
  const pilot = schoolDriver(following);
  const practice = new DriftPractice(course.line, { minimumSeconds: minSeconds, oppositeDirections: id === "transition", followLead: following });
  const roads = new RoadSpatialIndex(KRASNODAR_LAYOUT);
  const world = Object.assign(Object.create(World.prototype), { layout: KRASNODAR_LAYOUT, roadIndex: roads,
    perimeter: KRASNODAR_LAYOUT.bounds, deckSites: [], lights: [], puddles: [], cobbles: [], ramps: [],
    buildingIndex: new BuildingSpatialIndex([]),
  }) as World;
  let outcome;
  for (let tick = 0; tick < timeLimit * 60 && !outcome; tick++) {
    if (lead) lead.step(DT, leader.command(lead, car, tick, SCHOOL_FINISH, false, 1), world);
    const command = pilot.command(car, lead ?? car, tick, SCHOOL_FINISH, false, 1);
    const from = { x: car.pos.x, z: car.pos.z };
    const movement = car.step(DT, command, world);
    const clean = !movement.airborne && !movement.offRoad && !movement.rolled && !car.isFlipping && movement.impact === 0;
    const controlled = isControlledDrift(command.handbrake, command.steer, movement.drift, movement.speed, clean);
    const dx = lead ? lead.pos.x - car.pos.x : 0;
    const dz = lead ? lead.pos.z - car.pos.z : 0;
    const gap = Math.hypot(dx, dz);
    const onLead = !!lead && clean && gap >= 5 && gap <= 15
      && dx * Math.sin(car.heading) + dz * Math.cos(car.heading) >= gap * 0.53;
    const direction = Math.sign(car.vel.x * Math.cos(car.heading) - car.vel.z * Math.sin(car.heading));
    outcome = practice.update(from, car.pos, { clean, controlled, dt: DT, direction, following: onLead });
  }
  lead?.dispose();
  car.dispose();
  expect(outcome, `${practice.phase}: ${practice.driftSeconds.toFixed(2)} s`).toBe("passed");
});
