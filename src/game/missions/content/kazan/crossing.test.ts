import { Vector3 } from "three";
import { expect, it } from "vitest";
import { DT } from "../../../config";
import { guideAlongRoads, lineAlongRoads } from "../../../delivery-routing";
import type { CityLayout } from "../../../map-layouts";
import { KAZAN_DELIVERIES } from "./delivery";
import { KAZAN_LAYOUT } from "./layout";
import { RailwayCrossing } from "../../../railway-crossing";

it("moves the train and blocks both approaches during the published fixed-step window", () => {
  const railway = new RailwayCrossing(KAZAN_LAYOUT.railwayCrossing!);
  const { x, z } = railway.definition;
  expect(railway.status.closed).toBe(false);
  for (let tick = 0; tick < 15 * 60; tick++) railway.update(DT);
  expect(railway.status).toEqual({ closed: true, seconds: 24 });
  const start = railway.group.getObjectByName("railway-train")!.position.x;
  railway.update(0);
  expect(railway.group.getObjectByName("railway-train")!.position.x).toBe(start);
  for (let tick = 0; tick < 60; tick++) railway.update(DT);
  expect(railway.group.getObjectByName("railway-train")!.position.x).toBeGreaterThan(start);
  for (const sign of [-1, 1]) {
    const position = new Vector3(x, 0, z + sign * 5.4);
    const velocity = new Vector3(0, 0, -sign * 10);
    expect(railway.collide(position, 1.5, velocity, 0)).toBeCloseTo(10);
    expect(sign * (position.z - z)).toBeGreaterThan(6.5);
  }
  railway.reset();
  expect(railway.status.closed).toBe(false);
  expect(railway.collide(new Vector3(x, 0, z - 5.2), 1.5, new Vector3(0, 0, 10), 0)).toBe(0);
});

it("routes the navigation arrow and map back to the fork from the closed barrier", () => {
  const railway = new RailwayCrossing(KAZAN_LAYOUT.railwayCrossing!);
  const approach = { x: -109, z: 23 };
  const detourGate = KAZAN_DELIVERIES[1].route.gates!.find(gate => gate.id === "q02-overpass-exit")!;
  const aim = (layout: CityLayout) => guideAlongRoads(layout, detourGate.center)(approach);
  expect(aim(railway.navigationLayout(KAZAN_LAYOUT)).z).toBeGreaterThan(approach.z);
  for (let tick = 0; tick < 15 * 60; tick++) railway.update(DT);
  const closed = railway.navigationLayout(KAZAN_LAYOUT);
  expect(aim(closed).x).toBe(approach.x);
  expect(aim(closed).z).toBeLessThan(approach.z);
  const line = lineAlongRoads(closed, detourGate.center)(approach);
  expect(line.length).toBeGreaterThan(5);
  expect(line).toContainEqual({ x: -109, z: -43 });
  expect(line.some(point => Math.abs(point.x + 109) < 1 && point.z > 23)).toBe(false);
  for (let tick = 0; tick < 24 * 60; tick++) railway.update(DT);
  expect(aim(railway.navigationLayout(KAZAN_LAYOUT)).z).toBeGreaterThan(approach.z);
});
