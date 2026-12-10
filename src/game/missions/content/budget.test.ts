import { expect, it } from "vitest";
import { balance, newProfile } from "../../profile/model";
import { applySettlement } from "../../profile/settlement";
import { settleAttempt } from "../settle";
import { compileRunPlan, PUBLISHED_CONTENT } from "./registry";

it("reconciles the planned story budget with actual itemized receipts and living costs", () => {
  const expectedBalances = [61_600, 139_640, 242_120, 379_760, 552_560, 771_240];
  const profile = newProfile("budget");
  for (const [index, city] of PUBLISHED_CONTENT.entries()) {
    for (const card of city.storyCards) {
      const { missionId } = card.mission;
      const plan = compileRunPlan(card, { carId: "vaz2107turbo", tune: {} });
      const result = settleAttempt(plan, { attemptId: missionId, status: plan.family === "delivery" ? "completed" : "won",
        reason: plan.family === "delivery" ? "delivered" : "winner", elapsedTicks: 3000,
        metrics: { cargoIntegrity: 1 }, violations: [], vehicle: { carId: "vaz2107turbo", hp: 100, maxHp: 100 } });
      applySettlement(profile, result, false, true, {
        chapterCost: missionId.endsWith("06") ? { id: city.cityId, rub: city.livingCost } : undefined,
      });
    }
    expect(balance(profile.wallet), city.name).toBe(expectedBalances[index]);
  }
});
