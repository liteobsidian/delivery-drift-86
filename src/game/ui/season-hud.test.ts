import { expect, it } from "vitest";
import { beginAttempt } from "../missions/session";
import { plan, vehicle } from "../missions/test-fixtures";
import type { RunPlan } from "../missions/types";
import { describeSeasonHud, resolveSeasonMarker } from "./season-hud";

it("uses a directed gate until it clears, then gives the delivery bay its own radius", () => {
  const attempt = beginAttempt(plan, "delivery", vehicle);
  const center = { x: 8, y: 0, z: 2 };
  const gates = [{ id: "turn", center }];
  expect(resolveSeasonMarker({ attempt, gates, nextGateId: "turn" })).toEqual({ point: center, radius: 2 });
  expect(resolveSeasonMarker({ attempt, gates })).toEqual({ point: plan.rules.stops[0].bay, radius: 5, kind: "stop" });
});

it("guides a driver to the current unloading bay even if the next address already has a gate", () => {
  const card = structuredClone(plan);
  card.rules.stops[0].requiredGates = ["first-address"];
  const attempt = beginAttempt(card, "two-addresses", vehicle);
  attempt.delivery!.gates.add("first-address");
  const gates = [{ id: "second-address", center: { x: 90, y: 3, z: 50 } }];
  expect(resolveSeasonMarker({ attempt, gates, nextGateId: "second-address" }))
    .toEqual({ point: card.rules.stops[0].bay, radius: 5, kind: "stop" });
});

it("shows the assigned recipient and hold progress without implying a payout", () => {
  const attempt = beginAttempt(plan, "delivery", vehicle);
  attempt.elapsedTicks = 90 * 60;
  attempt.delivery!.holdTicks = 30;
  expect(describeSeasonHud({ attempt, title: "Заказ", gatesComplete: true })).toEqual({
    order: "Получатель · 1/1", timeLeft: 10, cargoVisible: true, status: "Держи тормоз · приёмка 0,5/0,7 с",
  });
  attempt.delivery!.holdTicks = 0;
  expect(describeSeasonHud({ attempt, title: "Заказ", gatesComplete: false }).status).toBe("Проезжай контрольные точки · затем остановись в жёлтой зоне");
  expect(describeSeasonHud({ attempt, title: "Заказ", gatesComplete: true }).status).toBe("Остановись в жёлтой зоне на 0,7 с");
});

it("uses the judge's role clock and status after a tandem restart", () => {
  const tandem: RunPlan = { ...plan, family: "tandem", rules: { timeLimit: 160, prize: 6000, rival: "Саня" } };
  const attempt = beginAttempt(tandem, "tandem", vehicle);
  attempt.elapsedTicks = 130 * 60;
  const competition = { remainingSeconds: 54.5, hudText: "Проезд 2/2 · Преследующий" };
  expect(describeSeasonHud({ attempt, title: "Тандем", competition })).toEqual({
    order: "Тандем", timeLeft: 54.5, cargoVisible: false, status: competition.hudText,
  });
  expect(resolveSeasonMarker({ attempt, competition: { nextGate: undefined } })).toBeUndefined();
});

it("distinguishes braking approach, overshoot, and wrong road level from a valid stop", () => {
  const attempt = beginAttempt(plan, "delivery", vehicle);
  const bay = plan.rules.stops[0].bay;
  const frame = { attempt, title: "Заказ", gatesComplete: true, location: {
    x: bay.x, z: bay.z - 10, heading: 0, layerId: bay.layerId, edgeId: bay.edgeId, speed: 10, brakeDeceleration: 8,
  } };
  expect(describeSeasonHud(frame).status).toContain("Начинай тормозить");
  frame.location.z = bay.z + 10;
  expect(describeSeasonHud(frame).status).toContain("зона позади");
  frame.location.z = bay.z;
  expect(describeSeasonHud(frame).status).toContain("Держи тормоз");
  frame.location.layerId = bay.layerId + 1;
  expect(describeSeasonHud(frame).status).toContain("по нужному уровню дороги");
});
