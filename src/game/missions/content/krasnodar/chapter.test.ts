import { expect, it } from "vitest";
import { KRASNODAR_PACKAGE } from "./package";

it("publishes the six Krasnodar events and a separate club sprint", () => {
  expect(KRASNODAR_PACKAGE.storyCards.map(card => card.mission.missionId)).toEqual(["K01", "K02", "K03", "K04", "K05", "K06"]);
  expect(KRASNODAR_PACKAGE.rematchCards.map(card => card.mission.missionId)).toEqual(["RM-K-SP", "RM-K-TD"]);
  const final = KRASNODAR_PACKAGE.storyCards.at(-1)!;
  expect(final.route.gates!.filter(gate => gate.id.startsWith("k06-split"))).toHaveLength(2);
  expect(final.route.gates!.some(gate => gate.center.y > 1)).toBe(true);
});
