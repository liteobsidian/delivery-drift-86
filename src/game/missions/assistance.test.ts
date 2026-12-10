import { describe, expect, it } from "vitest";
import { assistanceFor } from "./assistance";
import { compileRunPlan, getStoryCard } from "./content/registry";
import { settleAttempt } from "./settle";
import type { AttemptStatus, RunPlan } from "./types";

const vehicle = { carId: "vaz2107turbo", tune: {} };
const attempt = (status: AttemptStatus, options: { state?: "committed" | "active" | "abandoned"; missionId?: string; launch?: RunPlan["launch"] } = {}) => ({
  state: options.state ?? "committed",
  plan: { missionId: options.missionId ?? "K01", launch: options.launch ?? "story" },
  result: { status },
});

describe("assistance after completed failures", () => {
  it("counts the third loss for the same mission and ignores cancellations, wins, ties and archive", () => {
    const unrelated = [
      attempt("failed", { state: "active" }), attempt("failed", { state: "abandoned" }), attempt("completed"),
      attempt("failed", { missionId: "K02" }), attempt("failed", { launch: "archive" }),
      attempt("failed", { launch: "practice" }), attempt("tied"),
    ];
    expect(assistanceFor("K01", "delivery", "story", [])).toBeUndefined();
    expect(assistanceFor("K01", "delivery", "story", [...unrelated, attempt("failed"), attempt("failed")])).toBeUndefined();
    const losses = [...unrelated, ...Array.from({ length: 3 }, () => attempt("failed"))];
    expect(assistanceFor("K01", "delivery", "story", losses)).toBe("navigation");
    expect(assistanceFor("K01", "delivery", "archive", losses)).toBe("navigation");
    expect(assistanceFor("K01", "delivery", "practice", losses)).toBeUndefined();
    const raceLosses = Array.from({ length: 3 }, () => attempt("lost", { missionId: "K03" }));
    expect(assistanceFor("K03", "sprint", "story", raceLosses)).toBe("calmer-pace");
  });

  it("keeps the rules and reward right while putting the selected pace in the plan and the result", () => {
    const card = getStoryCard("K03")!;
    const standard = compileRunPlan(card, vehicle);
    const assisted = compileRunPlan(card, vehicle, "calmer-pace");
    expect(assisted.rules).toEqual(standard.rules);
    expect(assisted.rewardKey).toBe(standard.rewardKey);
    expect(assisted.rivalPace).toBeLessThan(1);
    const outcome = { attemptId: "attempt", status: "won" as const, reason: "finish", elapsedTicks: 1500,
      metrics: {}, vehicle: { carId: vehicle.carId, hp: 100, maxHp: 100 }, violations: [] };
    const result = settleAttempt(assisted, outcome);
    expect(result).toMatchObject({ assistance: "calmer-pace", rivalPace: assisted.rivalPace });
    expect(result.lines).toEqual(settleAttempt(standard, outcome).lines);
  });
});

it("returns a minimap trace following connected roads toward the current delivery gate", async () => {
  const { lineAlongRoads } = await import("../delivery-routing");
  const { isOnLayoutRoad } = await import("../map-layouts");
  const { KRASNODAR_LAYOUT } = await import("./content/krasnodar/layout");
  const { route } = getStoryCard("K01")!;
  const gate = route.gates!.find(entry => entry.id === "k-yard-turn")!;
  const line = lineAlongRoads(KRASNODAR_LAYOUT, gate.center)(route.spawn);
  expect(line.length).toBeGreaterThan(4);
  expect(line.at(-1)).toEqual(gate.center);
  expect(line.every(point => isOnLayoutRoad(KRASNODAR_LAYOUT, point.x, point.z))).toBe(true);
});
