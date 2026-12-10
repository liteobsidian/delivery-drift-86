import { describe, expect, it } from "vitest";
import { getStoryCard, PUBLISHED_CONTENT } from "./registry";
import { assertPublishedContent, validateContent } from "./validate";

describe("published content", () => {
  it("publishes all six complete chapters and rejects an invalid gate", () => {
    expect(PUBLISHED_CONTENT.map(city => city.cityId)).toEqual(["krasnodar", "sochi", "kazan", "spb", "yokohama", "tokyo"]);
    for (const city of PUBLISHED_CONTENT) {
      expect(city.storyCards.map(card => card.mission.missionId).sort()).toEqual(city.missions.map(entry => entry.id));
      expect(city.freeCards).toHaveLength(8);
      expect(city.rematchCards).toHaveLength(2);
    }
    expect(getStoryCard("T06")?.mission.family).toBe("tandem");
    expect(validateContent(PUBLISHED_CONTENT)).toEqual([]);
    const broken = structuredClone(PUBLISHED_CONTENT);
    broken[0].storyCards[0].route.firstGates = ["unknown-gate"];
    expect(validateContent(broken)).toContainEqual(expect.objectContaining({ missionId: "K01", code: "missing-gate" }));
    expect(() => assertPublishedContent(broken)).toThrow("krasnodar / K01 / route.firstGates / missing-gate");
  });
});

it("traverses both opening branches using physical, directed road support", async () => {
  const { crossGate, GateProgress } = await import("../gates");
  const { roadSupportAt } = await import("../../road-support");
  const { route } = getStoryCard("K01")!;
  const supportAt = (point: {x: number; y: number; z: number}, edges: readonly string[]) =>
    roadSupportAt(PUBLISHED_CONTENT[0].layout.roads, point.x, point.z, point.y + 0.4, edges);
  for (const branch of [
    ["k-yard-turn", "k-yard-exit", "k-bakery-junction", "k-bakery-bay"],
    ["k-avenue-signal", "k-avenue-exit", "k-bakery-junction", "k-bakery-bay"],
  ]) {
    const progress = new GateProgress(route.gates!, route.firstGates!);
    for (const [tick, id] of branch.entries()) {
      const gate = route.gates!.find(item => item.id === id)!;
      const at = (depth: number, lateral = 0) => ({
        x: gate.center.x + gate.forwardXZ.x * depth + gate.forwardXZ.z * lateral,
        y: gate.center.y,
        z: gate.center.z + gate.forwardXZ.z * depth - gate.forwardXZ.x * lateral,
      });
      const motion = { tick, kind: "drive" as const, supportAt };
      expect(crossGate(gate, at(1), at(-1), motion)).toBeNull();
      expect(crossGate(gate, at(-1, gate.halfWidth + 0.1), at(1, gate.halfWidth + 0.1), motion)).toBeNull();
      expect(crossGate(gate, at(-1), at(1), { ...motion, kind: "placement" })).toBeNull();
      expect(progress.advance({ center: at(-1), nose: at(-1) }, { center: at(1), nose: at(1) }, motion)
        .map(event => event.gateId)).toEqual([id]);
    }
    expect(progress.complete).toBe(true);
  }
});
