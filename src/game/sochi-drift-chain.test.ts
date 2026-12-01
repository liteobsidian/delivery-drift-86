import { expect, it } from "vitest";
import {
  SOCHI_DRIFT_ARCS, SochiDriftChain, type SochiDriftGate,
} from "./sochi-drift-chain";

const [first, second] = SOCHI_DRIFT_ARCS;

function gatePoint(gate: SochiDriftGate, along: number, across = 0) {
  return {
    x: gate.x + along * gate.dx + across * gate.dz,
    z: gate.z + along * gate.dz - across * gate.dx,
  };
}

function cross(chain: SochiDriftChain, gate: SochiDriftGate, dt = 0.2, controlled = false) {
  chain.update(gatePoint(gate, -1), gate, { dt, controlled });
}

function passFirstArc(chain: SochiDriftChain) {
  cross(chain, first.entry);
  cross(chain, first.apex, 0.2, true);
  cross(chain, first.exit, 0.2, true);
}

function waitInTransition(chain: SochiDriftChain, dt: number) {
  const point = gatePoint(first.exit, 1);
  chain.update(point, point, { dt, controlled: false });
}

it("scores both arcs in order and freezes a completed result", () => {
  const chain = new SochiDriftChain();
  expect(chain.snapshot()).toMatchObject({ phase: "approach", arc: 1, completedArcs: 0 });
  cross(chain, first.entry);
  expect(chain.snapshot()).toMatchObject({ phase: "arc", arc: 1, driftSeconds: 0 });
  cross(chain, first.apex, 0.2, true);
  cross(chain, first.exit, 0.2, true);
  expect(chain.snapshot()).toMatchObject({ phase: "transition", arc: 2, completedArcs: 1, transitionLeft: 6 });
  waitInTransition(chain, 4.5);
  cross(chain, second.entry);
  expect(chain.snapshot()).toMatchObject({ phase: "arc", arc: 2, driftSeconds: 0 });
  cross(chain, second.apex, 0.2, true);
  cross(chain, second.exit, 0.2, true);

  const passed = chain.snapshot();
  expect(passed).toMatchObject({ phase: "passed", arc: 2, completedArcs: 2, failure: null });
  chain.update(second.exit, second.exit, { dt: 60, controlled: false, fault: "hit" });
  cross(chain, first.entry);
  expect(chain.snapshot()).toEqual(passed);
});

it("ignores reverse, out-of-width, and second-arc entries at the start", () => {
  const chain = new SochiDriftChain();
  chain.update(gatePoint(first.entry, 1), gatePoint(first.entry, -1), { dt: 0.2, controlled: true });
  chain.update(gatePoint(first.entry, -1, 5.1), gatePoint(first.entry, 1, 5.1), { dt: 0.2, controlled: true });
  cross(chain, second.entry, 0.2, true);
  expect(chain.snapshot()).toMatchObject({ phase: "approach", completedArcs: 0, driftSeconds: 0 });
  cross(chain, first.entry);
  expect(chain.snapshot().phase).toBe("arc");
});

it("rejects a shortcut past the exit before the apex", () => {
  const chain = new SochiDriftChain();
  cross(chain, first.entry);
  cross(chain, first.exit, 0.6, true);
  expect(chain.snapshot()).toMatchObject({ phase: "failed", failure: "missed-gate", completedArcs: 0 });
});

it("rejects a scored arc if the car reverses through its entry", () => {
  const chain = new SochiDriftChain();
  cross(chain, first.entry);
  chain.update(gatePoint(first.entry, 1), gatePoint(first.entry, -1), { dt: 0.2, controlled: false });
  expect(chain.snapshot()).toMatchObject({ phase: "failed", failure: "missed-gate" });
});

it("rejects crossing the second entry beyond its width during the transition", () => {
  const chain = new SochiDriftChain();
  passFirstArc(chain);
  chain.update(gatePoint(second.entry, -1, 5.1), gatePoint(second.entry, 1, 5.1), { dt: 0.2, controlled: false });
  expect(chain.snapshot()).toMatchObject({ phase: "failed", arc: 2, completedArcs: 1, failure: "missed-gate" });
});

it("counts only the fractions of controlled steps between the entry and exit", () => {
  const chain = new SochiDriftChain();
  chain.update(gatePoint(first.entry, -1), gatePoint(first.entry, 1), { dt: 0.2, controlled: true });
  expect(chain.snapshot().driftSeconds).toBeCloseTo(0.1);
  cross(chain, first.apex, 0.15, true);
  chain.update(gatePoint(first.exit, -1), gatePoint(first.exit, 1), { dt: 0.2, controlled: true });

  expect(chain.snapshot()).toMatchObject({ phase: "failed", failure: "short-drift" });
  expect(chain.snapshot().driftSeconds).toBeCloseTo(0.35);
});

it("rejects a second arc without its own clean drift time", () => {
  const chain = new SochiDriftChain();
  passFirstArc(chain);
  cross(chain, second.entry);
  cross(chain, second.apex, 0.19, true);
  cross(chain, second.exit, 0.20, true);
  expect(chain.snapshot()).toMatchObject({ phase: "failed", arc: 2, completedArcs: 1, failure: "short-drift" });
});

it("accepts the second entry when the line is crossed exactly at the deadline", () => {
  const chain = new SochiDriftChain();
  passFirstArc(chain);
  waitInTransition(chain, 5.9);
  chain.update(gatePoint(second.entry, -1), gatePoint(second.entry, 1), { dt: 0.2, controlled: true });
  expect(chain.snapshot()).toMatchObject({ phase: "arc", arc: 2, failure: null });
  expect(chain.snapshot().driftSeconds).toBeCloseTo(0.1);
});

it("charges time starting at the first exit crossing and fails a late second entry", () => {
  const chain = new SochiDriftChain();
  cross(chain, first.entry);
  cross(chain, first.apex, 0.3, true);
  chain.update(gatePoint(first.exit, -1), gatePoint(first.exit, 1), { dt: 0.3, controlled: true });
  expect(chain.snapshot().transitionLeft).toBeCloseTo(5.85);
  waitInTransition(chain, 5.8);
  cross(chain, second.entry, 0.1);
  expect(chain.snapshot()).toMatchObject({
    phase: "failed", arc: 2, completedArcs: 1, transitionLeft: 0, failure: "transition-timeout",
  });

  cross(chain, first.entry);
  expect(chain.snapshot()).toMatchObject({
    phase: "arc", arc: 1, completedArcs: 0, driftSeconds: 0, failure: null,
  });
});

it("expires the transition while the car waits between arcs", () => {
  const chain = new SochiDriftChain();
  passFirstArc(chain);
  waitInTransition(chain, 6);
  expect(chain.snapshot()).toMatchObject({ phase: "failed", failure: "transition-timeout", transitionLeft: 0 });
});

it.each(["hit", "off-road"] as const)("fails a live attempt after %s", (fault) => {
  const chain = new SochiDriftChain();
  chain.update(gatePoint(first.entry, -2), gatePoint(first.entry, -1), { dt: 0.2, controlled: true, fault });
  expect(chain.snapshot().phase).toBe("approach");

  cross(chain, first.entry);
  chain.update(first.entry, gatePoint(first.entry, 1), { dt: 0.2, controlled: true, fault });
  expect(chain.snapshot()).toMatchObject({ phase: "failed", failure: fault, driftSeconds: 0 });
});
