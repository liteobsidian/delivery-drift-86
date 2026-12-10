import { expect, it, vi } from "vitest";
import { SeasonRun } from "./season-run";
import { frame, plan, vehicle } from "./test-fixtures";

it("SES-04 reuses the same calculated result after a failed write and waits for acknowledgement", async () => {
  const run = new SeasonRun("one", plan, vehicle);
  for (let tick = 0; tick < 180; tick++) run.tickCountdown();
  for (let tick = 0; tick < 42; tick++) run.step(frame);
  const write = vi.fn().mockRejectedValueOnce(new Error("storage")).mockResolvedValueOnce("receipt");
  expect(run.state.phase).toBe("settling");
  await expect(run.confirm(write)).rejects.toThrow("storage");
  expect(run.state.phase).toBe("settling");
  expect(run.step(frame)).toBeUndefined();
  await expect(run.confirm(write)).resolves.toBe("receipt");
  expect(write.mock.calls[0][0]).toBe(write.mock.calls[1][0]);
  expect(run.state.phase).toBe("result");
});

it("SES-04 blocks overlapping writes and SES-05 abandons an unfinished attempt without payment", async () => {
  const run = new SeasonRun("one", plan, vehicle);
  run.abandon();
  expect(run.state.phase).toBe("abandoned");
  expect(run.step(frame)).toBeUndefined();
  const write = vi.fn(async () => "receipt");
  expect(await run.confirm(write)).toBeUndefined();
  expect(write).not.toHaveBeenCalled();

  const other = new SeasonRun("two", plan, vehicle);
  for (let tick = 0; tick < 180; tick++) other.tickCountdown();
  for (let tick = 0; tick < 42; tick++) other.step(frame);
  const saved = other.confirm(write);
  expect(await other.confirm(write)).toBeUndefined();
  await expect(saved).resolves.toBe("receipt");
  expect(write).toHaveBeenCalledTimes(1);
});
