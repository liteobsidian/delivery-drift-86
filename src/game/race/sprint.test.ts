import { expect, it } from "vitest";
import { beginSprint, sprintResult, stepSprint, type RaceReplayFrame } from "./sprint";

const pose = { x: 0, y: 0, z: 0, heading: 0 };
const replay = (tick: number): RaceReplayFrame => ({ tick, player: pose, rival: pose });
const run = (fraction: number) => ({
  startCrossed: false, gates: [{ gateId: "finish", fraction, point: pose, tick: 601 }],
  finished: true, destroyed: false, missedGate: false,
});
const underway = { ...run(0), gates: [], finished: false };

it("waits for the second nose, comparing the unrounded adjusted stamps at the exact 0.010 s threshold", () => {
  const first = stepSprint(beginSprint(), {
    countdown: false, limitTicks: 900, from: replay(600), to: replay(601), player: run(0.2), rival: underway,
  });
  expect(sprintResult(first, 601)).toBeUndefined();
  const last = stepSprint(first, {
    countdown: false, limitTicks: 900, from: replay(600), to: replay(601), player: underway, rival: run(0.8),
  });
  expect(sprintResult(last, 601)?.status).toBe("tied");
  const later = stepSprint(first, {
    countdown: false, limitTicks: 900, from: replay(600), to: replay(601), player: underway, rival: run(0.800001),
  });
  expect(sprintResult(later, 601)?.status).toBe("won");
});

it("accepts the exact limit and treats destruction on the finish tick as a DNF", () => {
  const state = stepSprint(beginSprint(), {
    countdown: false, limitTicks: 601, from: replay(600), to: replay(601),
    player: run(1), rival: { ...run(0.4), destroyed: true },
  });
  expect(sprintResult(state, 601)).toMatchObject({ status: "won", reason: "rival-dnf", eventTick: 601 });
  const missed = stepSprint(beginSprint(), {
    countdown: false, limitTicks: 601, from: replay(601), to: replay(602),
    player: run(0.01), rival: { ...underway, missedGate: true },
  });
  expect(sprintResult(missed, 602)).toMatchObject({ status: "failed", reason: "double-dnf" });
  expect(missed.rival.dnf).toBe("missed-gate");
});
