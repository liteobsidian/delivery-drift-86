import { expect, it } from "vitest";
import * as THREE from "three";
import { RailwayCrossing } from "../../../railway-crossing";
import { SOCHI_LAYOUT } from "./layout";

it("keeps the isolated Sochi train and its collision inside the fence through the whole timetable", () => {
  const definition = SOCHI_LAYOUT.railwayCrossing!;
  const crossing = new RailwayCrossing(definition);
  const train = crossing.group.getObjectByName("railway-train")!;
  let visitedAtLeastOnePosition = false;
  const sampledBounds = new THREE.Box3();
  for (let tick = 0; tick < (definition.closedSeconds + definition.openSeconds) * 60; tick++) {
    crossing.update(1 / 60);
    if (!train.visible) continue;
    visitedAtLeastOnePosition = true;
    sampledBounds.setFromObject(train);
    expect(sampledBounds.min.x).toBeGreaterThanOrEqual(definition.minX - 0.001);
    expect(sampledBounds.max.x).toBeLessThanOrEqual(definition.maxX + 0.001);
    const position = new THREE.Vector3(-59, 2.8, 61);
    const velocity = new THREE.Vector3(8, 0, -5);
    expect(crossing.collide(position, 1.5, velocity, position.y)).toBe(0);
    expect(position.toArray()).toEqual([-59, 2.8, 61]);
  }
  expect(visitedAtLeastOnePosition).toBe(true);
});
