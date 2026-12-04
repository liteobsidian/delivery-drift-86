import { describe, expect, it } from "vitest";
import { formatCompactNumber } from "./number-format";

describe("compact game numbers", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1_000, "1к"],
    [1_250, "1,3к"],
    [100_000, "100к"],
    [999_949, "999,9к"],
    [999_950, "1М"],
    [2_200_000, "2,2М"],
    [-2_200_000, "-2,2М"],
    [1_200_000_000, "1,2млрд"],
  ])("formats %s as %s", (amount, label) => {
    expect(formatCompactNumber(amount)).toBe(label);
  });
});
