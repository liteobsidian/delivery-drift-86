import { expect, it } from "vitest";
import { settleAttempt } from "./settle";
import { plan, vehicle } from "./test-fixtures";
import type { AttemptOutcome } from "./types";

const outcome: AttemptOutcome = {
  attemptId: "test", status: "completed", reason: "delivered", elapsedTicks: 120, vehicle,
  metrics: { cargoIntegrity: 0.9, showQuality: 0.8 },
  violations: [],
};
const amount = (result: AttemptOutcome) => settleAttempt(plan, result).lines.reduce((sum, line) => sum + line.amount, 0);

it("PAY-01 produces the four contractual examples and stable rows", () => {
  expect(amount(outcome)).toBe(12280);
  expect(amount({ ...outcome, metrics: { cargoIntegrity: 0.9, showQuality: 0 } })).toBe(10680);
  expect(amount({ ...outcome, violations: [{ kind: "wrong-way", source: "k-avenue-signal" }] })).toBe(10680);
  expect(amount({ ...outcome, violations: [{ kind: "red-light", source: "signal", fine: 800 }] })).toBe(8800);
  expect(amount({ ...outcome, status: "failed", reason: "item-integrity" })).toBe(0);
  expect(settleAttempt(plan, outcome)).toEqual(settleAttempt(plan, outcome));
});
