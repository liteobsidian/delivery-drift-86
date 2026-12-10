import { describe, expect, it } from "vitest";
import { getStoryCard } from "../missions/content/registry";
import type { RaceResult } from "../missions/types";
import { bestCareerStars, careerStars } from "./season-career-rating";

const delivery = getStoryCard("K01")!;
const sprint = getStoryCard("K03")!;
const tandem = getStoryCard("K05")!;

function result(card: typeof delivery, metrics: RaceResult["metrics"], extras: Partial<RaceResult> = {}): RaceResult {
  return {
    ...card.mission, version: 1, attemptId: "test", status: card === delivery ? "completed" : "won",
    elapsedTicks: 1, reason: "", metrics, vehicle: { carId: "vaz2107turbo", hp: 100, maxHp: 100 },
    violations: [], lines: [], ...extras,
  };
}

describe("career stars", () => {
  it("keeps the clean delivery's stars after a weaker replay with a different offer ID", () => {
    const clean = result(delivery, { cargoIntegrity: 0.99 }, { offerId: "story-offer" });
    const poorer = result(delivery, { cargoIntegrity: 0.96 }, { offerId: "archive-offer" });
    expect(bestCareerStars([clean, poorer]).get("K01")).toBe(3);
    expect(careerStars(delivery, poorer)).toBe(2);
  });

  it("lets a completed mission keep its completion star when only a failed replay is available", () => {
    const failed = result(delivery, { cargoIntegrity: 0.99 }, { status: "failed" });
    expect(bestCareerStars([failed]).has("K01")).toBe(false);
  });

  it("uses adjusted sprint time and awards no stars for a loss", () => {
    expect(careerStars(sprint, result(sprint, { recordElapsedTicks: 1 }))).toBe(3);
    expect(careerStars(sprint, result(sprint, { recordElapsedTicks: 1 }, { status: "lost" }))).toBe(0);
    expect(careerStars(sprint, result(sprint, { recordElapsedTicks: 100_000 }))).toBe(1);
  });

  it("uses the combined tandem score and caps the calmer-pace result at two stars", () => {
    expect(careerStars(tandem, result(tandem, { score: 160 }))).toBe(3);
    expect(careerStars(tandem, result(tandem, { score: 160 }, { assistance: "calmer-pace" }))).toBe(2);
    expect(careerStars(tandem, result(tandem, { score: 129 }))).toBe(1);
  });
});
