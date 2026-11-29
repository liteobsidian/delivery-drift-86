import { expect, it } from "vitest";
import { formatLapSplitDelta, lapSplitDelta, sanitizeLapSplits } from "./lap-splits";

it("copies complete cumulative times when the finish matches the record", () => {
  const saved = [12.4, 25, 39.2];
  const splits = sanitizeLapSplits(saved, 39.2, 3);
  expect(splits).toEqual([12.4, 25, 39.2]);
  expect(splits).not.toBe(saved);
});

it.each([
  { value: { 0: 12.4, 1: 25, 2: 39.2, length: 3 }, total: 39.2, gateCount: 3 },
  { value: [], total: 0, gateCount: 0 },
  { value: [12.4, 25, 39.2], total: 39.2, gateCount: 4 },
  { value: [12.4, , 39.2], total: 39.2, gateCount: 3 },
  { value: [12.4, "25", 39.2], total: 39.2, gateCount: 3 },
  { value: [0, 25, 39.2], total: 39.2, gateCount: 3 },
  { value: [-1, 25, 39.2], total: 39.2, gateCount: 3 },
  { value: [12.4, 12.4, 39.2], total: 39.2, gateCount: 3 },
  { value: [12.4, 11, 39.2], total: 39.2, gateCount: 3 },
  { value: [12.4, 25, 39.2], total: 39, gateCount: 3 },
  { value: [12.4, NaN, 39.2], total: 39.2, gateCount: 3 },
  { value: [12.4, 25, Infinity], total: Infinity, gateCount: 3 },
])("rejects invalid cumulative times $value for a $total-second record", ({ value, total, gateCount }) => {
  expect(sanitizeLapSplits(value, total, gateCount)).toBeUndefined();
});

it("compares elapsed time to the matching gate without rounding", () => {
  const reference = [10, 25, 39.2];
  expect(lapSplitDelta(24.94, reference, 1)).toBeCloseTo(-0.06);
  expect(lapSplitDelta(10.27, reference, 0)).toBeCloseTo(0.27);
  expect(lapSplitDelta(39.2, reference, 2)).toBe(0);
});

it("omits the delta when the matching gate has no reference", () => {
  expect(lapSplitDelta(25, undefined, 1)).toBeUndefined();
  expect(lapSplitDelta(25, [10], 1)).toBeUndefined();
});

it.each([
  [1.24, "+1,2 с"],
  [-1.25, "−1,3 с"],
  [0, "±0,0 с"],
  [-0.04, "±0,0 с"],
  [0.04, "±0,0 с"],
])("formats a %s-second delta with a localized sign and one decimal", (value, expected) => {
  expect(formatLapSplitDelta(value)).toBe(expected);
});
