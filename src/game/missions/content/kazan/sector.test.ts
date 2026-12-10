import { expect, it } from "vitest";
import { newProfile } from "../../../profile/model";
import { applySettlement } from "../../../profile/settlement";
import { beginAttempt, pauseAttempt, resumeAttempt, startAttempt, stepAttempt } from "../../session";
import { settleAttempt } from "../../settle";
import type { AttemptFrame, DeliveryRunPlan } from "../../types";
import { KAZAN_DELIVERIES } from "./delivery";

const card = KAZAN_DELIVERIES[2];
if (card.mission.family !== "delivery") throw new Error("Missing warehouse delivery");
const plan: DeliveryRunPlan = { ...card.mission, vehicle: { carId: newProfile("sector-fixture").garage.selectedCarId, tune: {} },
  launch: "story", rewardKey: "story:Q04", routeVariant: "main", timeOfDay: "day" };
const stop = plan.rules.stops[1];
const sector = plan.rules.optionalSector!;

function finishSector(seconds: number, integrity: number, route: "sector" | "bypass", launch: DeliveryRunPlan["launch"] = "story") {
  const activePlan = { ...plan, launch, rewardKey: launch === "story" ? plan.rewardKey : undefined };
  const vehicle = { carId: plan.vehicle.carId, hp: 100, maxHp: 100 };
  const attempt = beginAttempt(activePlan, "warehouse-test", vehicle);
  startAttempt(attempt);
  const frame: AttemptFrame = {
    vehicle, position: { ...plan.rules.stops[0].bay }, speed: 0,
    cargo: Object.fromEntries(plan.rules.items.map(item => [item.id, integrity])),
    gates: plan.rules.stops[0].requiredGates, optionalSectorSupported: true,
  };
  for (let tick = 0; tick < 42; tick++) stepAttempt(attempt, frame);
  const drive = (gates?: string[]) => stepAttempt(attempt, { ...frame, speed: 8, gates });
  drive(route === "sector" ? [sector.entryGate] : []);
  pauseAttempt(attempt);
  for (let tick = 0; tick < 90; tick++) drive();
  resumeAttempt(attempt);
  for (let tick = 1; tick < seconds * 60; tick++) drive();
  drive(route === "sector" ? [sector.exitGate] : []);
  let result;
  for (let tick = 0; tick < 42; tick++) result = stepAttempt(attempt, { ...frame, position: stop.bay, gates: stop.requiredGates });
  if (!result) throw new Error("Warehouse did not accept the delivery");
  return settleAttempt(activePlan, result);
}

it("records exactly 22 seconds with 99 percent cargo once and leaves ordinary receipts unchanged", () => {
  const result = finishSector(22, 0.99, "sector");
  const bypass = finishSector(22, 0.99, "bypass");
  expect(result.lines).toEqual(bypass.lines);
  expect(result.optionalSector).toMatchObject({ id: sector.id, elapsedTicks: 1320, cargoIntegrity: 0.99 });
  const profile = newProfile("warehouse");
  const paid = applySettlement(profile, result, false, true);
  expect(paid).not.toBe("invalid");
  const archive = finishSector(21, 0.99, "sector", "archive");
  expect(archive.lines).toEqual([]);
  applySettlement(profile, archive, false, true);
  expect(profile.story.deliverySectors).toEqual({ [sector.id]: archive.optionalSector });
});

it.each([[22 + 1 / 60, 0.99, "sector"], [22, 0.98, "sector"], [21, 1, "bypass"]] as const)(
  "keeps ordinary acceptance after a declined or missed optional target (%s, %s, %s)", (time, cargo, route) => {
    const result = finishSector(time, cargo, route);
    expect(result.status).toBe("completed");
    expect(result.optionalSector).toBeUndefined();
  },
);
