import { describe, expect, it } from "vitest";
import { beginAttempt, pauseAttempt, resumeAttempt, startAttempt, stepAttempt } from "./session";
import { frame, plan, vehicle } from "./test-fixtures";

describe("attempt", () => {
  it("SES-02 freezes ticks and continuous delivery while paused", () => {
    const run = beginAttempt(plan, "one", vehicle);
    expect(run.phase).toBe("countdown");
    stepAttempt(run, frame);
    startAttempt(run);
    for (let i = 0; i < 41; i++) stepAttempt(run, frame);
    pauseAttempt(run);
    stepAttempt(run, frame);
    expect(run.elapsedTicks).toBe(41);
    resumeAttempt(run);
    expect(stepAttempt(run, frame)?.status).toBe("completed");
    expect(run.phase).toBe("settling");
    expect(beginAttempt(plan, "two", vehicle)).toMatchObject({ attemptId: "two", elapsedTicks: 0, phase: "countdown" });
  });

  it("SES-03 gives destruction priority and publishes only one terminal outcome", () => {
    const run = beginAttempt(plan, "one", vehicle);
    startAttempt(run);
    for (let i = 0; i < 41; i++) stepAttempt(run, frame);
    expect(stepAttempt(run, { ...frame, vehicle: { ...vehicle, hp: 0 } })).toMatchObject({
      status: "failed", reason: "destroyed", elapsedTicks: 42, vehicle: { hp: 0 },
    });
    expect(stepAttempt(run, frame)).toBeUndefined();
  });
});
