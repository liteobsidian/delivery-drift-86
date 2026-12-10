import { expect, test } from "vitest";
import { applySettlement } from "./settlement";
import { newProfile } from "./model";
import type { RaceResult } from "../missions/types";

const result: RaceResult = {
  attemptId: "attempt", version: 1, missionId: "K02", family: "delivery", routeVersion: 1, rulesVersion: 1,
  rewardKey: "career:K02:first-success", status: "completed", reason: "delivered",
  elapsedTicks: 210, metrics: {}, vehicle: { carId: "vaz2107turbo", hp: 51, maxHp: 100 }, violations: [],
  lines: [{ kind: "base", source: "K02", amount: 9600 }, { kind: "service-tip", source: "K02", amount: 1080 },
    { kind: "show-tip", source: "K02", amount: 1600 }],
  progress: { missionCompleted: "K02" },
};

test("commits wallet, body and records to one snapshot", () => {
  const profile = newProfile("local");
  expect(applySettlement(profile, result, false, true)).toMatchObject({ walletDelta: 12280, revision: 1 });
  expect(profile.wallet.earnedRub).toBe(20280);
  expect(profile.garage.ownedById.vaz2107turbo?.body.hp).toBe(51);
  expect(profile.career.completedMissionIds).toEqual([]);
  expect(applySettlement(profile, result, true, true)).toMatchObject({ walletDelta: 0, zeroReason: "rewardClaimed" });
  expect(profile.wallet.earnedRub).toBe(20280);
});

test("penalties can spend existing money to zero and disclose the unpaid remainder", () => {
  const profile = newProfile("local");
  profile.wallet = { legacyRub: 99, earnedRub: 1 };
  expect(applySettlement(profile, {
    ...result,
    lines: [...result.lines, { kind: "fine", source: "collision", amount: -12500 }],
  }, false, true)).toMatchObject({ walletDelta: -100, unpaidRub: 120 });
  expect(profile.wallet).toEqual({ legacyRub: 0, earnedRub: 0 });
});

test("charges only the available household contribution and discloses it on the receipt", () => {
  const profile = newProfile("local");
  profile.wallet = { legacyRub: 0, earnedRub: 0 };
  const receipt = applySettlement(profile, { ...result, lines: [{ kind: "club-prize", source: "K06", amount: 1500 }] },
    false, true, { chapterCost: { id: "living:K", rub: 4000 } });
  expect(receipt).toMatchObject({
    lines: [{ kind: "club-prize", source: "K06", amount: 1500 }, { kind: "chapter-cost", source: "living:K", amount: -1500 }],
    walletDelta: 0, balanceBefore: 0, balanceAfter: 0, unpaidRub: 0,
  });
});

test("records the player's adjusted sprint time, independently of when the judge closed the race", () => {
  const profile = newProfile("local");
  const sprint: RaceResult = { ...result, missionId: "K03", family: "sprint", status: "won",
    rewardKey: undefined, lines: [], elapsedTicks: 1500, metrics: { recordElapsedTicks: 1275.5 } };
  applySettlement(profile, sprint, false, true, { recordKey: "sprint" });
  applySettlement(profile, { ...sprint, elapsedTicks: 1400, metrics: { recordElapsedTicks: 1300 } },
    false, true, { recordKey: "sprint" });
  expect(profile.records.sprint).toMatchObject({ elapsedTicks: 1275.5, status: "won" });
});
