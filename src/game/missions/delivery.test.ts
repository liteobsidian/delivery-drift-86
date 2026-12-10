import { expect, it } from "vitest";
import { beginAttempt, startAttempt, stepAttempt } from "./session";
import { frame, plan, vehicle } from "./test-fixtures";

it("DEL-02 requires the ordered correct road layer and resets an interrupted 42-tick hold", () => {
  const run = beginAttempt(plan, "hold", vehicle);
  startAttempt(run);
  for (let i = 0; i < 43; i++) stepAttempt(run, { ...frame, position: { ...frame.position, layerId: 1 } });
  expect(run.delivery?.holdTicks).toBe(0);
  for (let i = 0; i < 41; i++) stepAttempt(run, frame);
  stepAttempt(run, { ...frame, speed: 1.01 });
  for (let i = 0; i < 3; i++) stepAttempt(run, frame);
  expect(run.delivery?.holdTicks).toBe(3);
  for (let i = 0; i < 38; i++) stepAttempt(run, frame);
  expect(stepAttempt(run, frame)?.status).toBe("completed");
});

it("DEL-03 checks compulsory individual items at the exact S04 time boundary", () => {
  const run = beginAttempt({
    ...plan, missionId: "S04",
    rules: { ...plan.rules, timeLimit: 2, items: [
      { id: "fine", value: 1, required: true, minimum: 0.85 },
      { id: "broken", value: 1, required: true, minimum: 0.85 },
    ], stops: [{ ...plan.rules.stops[0], holdSeconds: 2 }] },
  }, "items", vehicle);
  startAttempt(run);
  const loaded = { ...frame, cargo: { fine: 1, broken: 0.8 } };
  for (let i = 0; i < 119; i++) stepAttempt(run, loaded);
  expect(stepAttempt(run, loaded)).toMatchObject({
    status: "failed", reason: "item-integrity", metrics: { cargoIntegrity: 0.9, rejectedItem: "broken", rejectedIntegrity: 0.8 },
  });
});
