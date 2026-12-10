import { expect, it } from "vitest";
import { beginPass, scorePass, stepTandem, type TandemObservation } from "./tandem";

const arcs = [{ entry: "entry", apex: "apex", exit: "exit", sign: 1 }] as const;
const gate = (gateId: string, fraction: number) => ({ gateId, fraction, point: { x: 0, y: 0, z: 0 }, tick: 0 });
const base: TandemObservation = {
  station: 0, lateral: 0, angle: 0.4, speed: 12, trackSpeed: 12,
  wheelsOut: 0, headingError: 0.3, crossings: [],
};
const dt = 1 / 60;

function drift(duration: number) {
  const role = beginPass("lead", arcs);
  const active = new Set<string>();
  for (let tick = 0; tick < 42; tick++) {
    stepTandem(role, { ...base, station: tick * 0.2, crossings: [
      ...(tick === 0 ? [gate("entry", (0.7 - duration) / dt)] : []),
      ...(tick === 20 ? [gate("apex", 0.5)] : []),
      ...(tick === 41 ? [gate("exit", 1)] : []),
    ] }, undefined, arcs, active, dt, 4, 4);
  }
  role.complete = true;
  return role;
}

it("uses the fractional gate boundaries for the mandatory continuous 0.700 seconds", () => {
  expect(scorePass(drift(0.699), "player").perZone[0].requiredDrift).toBe(false);
  expect(scorePass(drift(0.700), "player").perZone[0].requiredDrift).toBe(true);
});

it("charges one light episode to its initiator and scores a pass with all wheels out at zero", () => {
  const role = drift(0.7);
  const originalScore = scorePass(role, "player").score;
  role.contacts.push({ tick: 12, initiator: "player", severity: "light", reason: "rear-end" });
  expect(scorePass(role, "player").score).toBeCloseTo(originalScore - 10);
  expect(scorePass(role, "rival").score).toBe(originalScore);
  role.complete = false;
  stepTandem(role, { ...base, wheelsOut: 4 }, undefined, arcs, new Set(), dt, 4, 4);
  expect(scorePass(role, "player")).toMatchObject({ completed: false, score: 0, faults: ["off-course"] });
});

it("gives a player chasing room for a short slide and a brief trip off the road", () => {
  const chase = (relaxed: boolean) => {
    const pass = beginPass("chase", arcs, relaxed);
    const active = new Set<string>();
    for (let tick = 0; tick < 54; tick++) {
      const station = tick * 0.2;
      const sample = { ...base, station, angle: tick < 30 ? 0.15 : 0,
        wheelsOut: tick >= 30 && tick < 48 ? 4 : 0,
        crossings: tick === 0 ? [gate("entry", 0)] : tick === 53 ? [gate("exit", 1)] : [] };
      stepTandem(pass, sample, { ...base, station: station + 18, matched: true }, arcs, active, dt, 4, 4);
    }
    pass.complete = true;
    return scorePass(pass, "player");
  };
  const relaxed = chase(true);
  expect(relaxed).toMatchObject({ completed: true, faults: [], perZone: [{ requiredDrift: true }] });
  expect(relaxed.perZone[0].features.proximity).toBeGreaterThan(0.5);
  expect(chase(false)).toMatchObject({ completed: false, score: 0, faults: ["off-course"] });
});
