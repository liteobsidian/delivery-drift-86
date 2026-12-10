import { expect, it } from "vitest";
import { SOCHI_PACKAGE } from "./package";
import { SOCHI_LAYOUT, SOCHI_ROADS } from "./layout";
import { roadSupportAt } from "../../../road-support";
import { evaluateDelivery } from "../../delivery";
import { GateProgress } from "../../gates";

it("publishes six different story routes and both club rematches", () => {
  expect(SOCHI_PACKAGE.storyCards.map(({ mission }) => mission.missionId)).toEqual(["S01", "S02", "S03", "S04", "S05", "S06"]);
  expect(new Set(SOCHI_PACKAGE.storyCards.map(({ route }) => route.firstGates?.[0])).size).toBe(6);
  expect(SOCHI_PACKAGE.freeCards).toHaveLength(8);
  expect(SOCHI_PACKAGE.rematchCards).toHaveLength(2);
});

it("uses separate heights and legal crossings on both photo delivery routes", () => {
  const { route } = SOCHI_PACKAGE.storyCards[1];
  const gates = route.gates!;
  const traverse = (ids: string[]) => {
    const progress = new GateProgress(gates, route.firstGates!);
    for (const id of ids) {
      const gate = gates.find(candidate => candidate.id === id)!;
      const p = (t: number) => ({
        x: gate.center.x + gate.forwardXZ.x * t, y: gate.center.y, z: gate.center.z + gate.forwardXZ.z * t,
      });
      const crossings = progress.advance({ center: p(-0.2), nose: p(-0.2) }, { center: p(0.2), nose: p(0.2) }, {
        tick: 1, kind: "drive",
        supportAt: (point, edges) => roadSupportAt(SOCHI_LAYOUT.roads, point.x, point.z, point.y + 0.4, edges),
      });
      expect(crossings.map(crossing => crossing.gateId)).toEqual([id]);
    }
    expect(progress.complete).toBe(true);
  };
  traverse(["s02-lower", "s02-lower-exit", "s02-dry", "s02-bypass", "s02-bay"]);
  traverse(["s02-upper", "s02-upper-exit", "s02-dry", "s02-show-entry", "s02-show-exit", "s02-bay"]);
  expect(Math.max(...SOCHI_ROADS.upper.elevations!)).toBeGreaterThan(7);
  expect(Math.max(...SOCHI_ROADS.lower.elevations!)).toBeLessThan(3);
});

it("places the upper technical stop after its gate and requires two continuous seconds", () => {
  const { mission, route } = SOCHI_PACKAGE.storyCards[3];
  if (mission.family !== "delivery") throw new Error("Missing S04");
  const stop = mission.rules.stops[0];
  const approach = route.gates!.find(gate => gate.id === stop.requiredGates![0])!;
  expect(approach.center.y).toBeGreaterThan(7);
  expect(stop.bay.x).toBeLessThan(approach.center.x);
  expect(stop.holdSeconds).toBe(2);
  const state = { stopIndex: 0, holdTicks: 0, gates: new Set<string>() };
  const frame = {
    position: stop.bay, speed: 0, gates: stop.requiredGates,
    vehicle: { carId: "vaz2107turbo", hp: 100, maxHp: 100 }, cargo: { "light-console": 1 },
  };
  for (let tick = 0; tick < 120; tick++) {
    expect(evaluateDelivery(state, { ...frame, position: { x: 49, z: 0, layerId: 0 } }, mission.rules)).toBeUndefined();
  }
  for (let tick = 0; tick < 119; tick++) {
    expect(evaluateDelivery(state, frame, mission.rules)).toBeUndefined();
  }
  expect(evaluateDelivery(state, { ...frame, speed: 1.01 }, mission.rules)).toBeUndefined();
  for (let tick = 0; tick < 119; tick++) {
    expect(evaluateDelivery(state, frame, mission.rules)).toBeUndefined();
  }
  expect(evaluateDelivery(state, frame, mission.rules)?.status).toBe("completed");
});

it("keeps the underpass and overlook deck distinct in the same XZ region", () => {
  const { upper, underpass } = SOCHI_ROADS;
  const x = -14.5, z = -46.6;
  expect(roadSupportAt(SOCHI_LAYOUT.roads, x, z, 0.4)).toMatchObject({ height: 0, edgeId: underpass.id, layerId: 1 });
  expect(roadSupportAt(SOCHI_LAYOUT.roads, x, z, Infinity)).toMatchObject({ edgeId: upper.id, layerId: 0 });
  expect(roadSupportAt(SOCHI_LAYOUT.roads, x, z, Infinity)!.height).toBeGreaterThan(7.5);
});
