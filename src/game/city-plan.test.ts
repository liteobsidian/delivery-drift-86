import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { compileCity } from "./city-plan";
import { auditClearance } from "./city-clearance";
import { deck, deckHeight } from "./deck";
import { auditRoadNetwork, hasRoadConnection } from "./delivery-routing";
import { Guardrails } from "./guardrails";
import type { CityLayout } from "./map-layouts";
import { PUBLISHED_CONTENT } from "./missions/content/registry";
import { roadSupportAt } from "./road-support";
import plan from "./missions/content/sochi/city.json";

it("rejects malformed, disconnected and blind streets", () => {
  const change = (points: (string | number[])[]) => compileCity({ ...plan, roads: {
    ...plan.roads, test: { id: "extra", width: 10, points },
  }}).layout;
  expect(() => compileCity({ ...plan, bounds: { ...plan.bounds, minX: NaN } })).toThrow(/bounds/);
  expect(() => change(["origin:0:1", [0, 0]])).toThrow(/origin/);
  expect(() => compileCity({ ...plan, trafficRoutes: [{ id: "bus", path: ["upper", "-upper"] }] })).toThrow(/ground route/);
  expect(() => change(["missing:1", [0, 0]])).toThrow(/missing/);
  expect(() => change([[0, 0], [1, 0, 6]])).toThrow(/grade/);
  expect(() => change([[0, 0], [0, 0]])).toThrow(/grade/);
  expect(() => change([[0, 0], [999, 0]])).toThrow(/test:1/);
  expect(auditRoadNetwork(change([[158, 158], [158, 180]]))).toContainEqual({ id: "extra", issue: "isolated-street" });
  expect(auditRoadNetwork(change(["shelf:0", [-175, 140]]))).toContainEqual({ id: "extra", issue: "dead-end" });
});

it("distinguishes a flyover from an at-grade crossing, including at the origin", () => {
  const cross = (height: number, tunnel: boolean): CityLayout => ({
    ...PUBLISHED_CONTENT[0].layout,
    roads: [
      { id: "surface", width: 8, points: [{ x: -40, z: 0 }, { x: 40, z: 0 }] },
      { id: "deck", width: 8, points: [{ x: 0, z: -40 }, { x: 0, z: 40 }],
        elevations: [height, height], openSpans: tunnel ? [0] : [] },
    ],
  });
  const a = { x: -30, z: 0 }, b = { x: 0, z: -30 };
  expect(hasRoadConnection(cross(0, false), a, b)).toBe(true);
  expect(hasRoadConnection(cross(6, true), a, b)).toBe(false);
  expect(auditClearance(cross(6, true))).toEqual([]);
  expect(auditClearance(cross(1, true))).toHaveLength(1);
  expect(auditClearance(cross(6, false))).toHaveLength(1);
});

describe.each(PUBLISHED_CONTENT)("$cityId", ({ layout }) => {
  it("finds the same road by index as by exhaustive search", () => {
    const { bounds } = layout;
    // Small lists skip indexing. Compare each single street in source order.
    const expected = (x: number, z: number) => layout.roads.reduce((high, road) => {
      const match = roadSupportAt([road], x, z, Infinity);
      return match && (!high || match.height > high.height) ? match : high;
    }, null as ReturnType<typeof roadSupportAt>);
    for (let x = bounds.minX; x <= bounds.maxX; x += 13) for (let z = bounds.minZ; z <= bounds.maxZ; z += 13) {
      expect(roadSupportAt(layout.roads, x, z, Infinity)?.height).toEqual(expected(x, z)?.height);
    }
  });

  it("allows driving through every segment without a step or a barrier across the lane", () => {
    const rails = new Guardrails(layout);
    const faults = new Set<string>();
    const pos = new Vector3(), velocity = new Vector3();
    for (const road of layout.roads) {
      const sections = deck(road).sections;
      for (let i = 1; i < sections.length; i++) {
        const a = sections[i - 1][1], b = sections[i][1];
        const steps = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z));
        for (let j = 0; j <= steps; j++) {
          const t = j / steps;
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          const height = deckHeight(road, x, z) ?? 0;
          const support = roadSupportAt(layout.roads, x, z, height + 0.4);
          if (!support || Math.abs(support.height - height) > 0.025 || Math.abs(a.y - b.y) / steps > 0.4) {
            faults.add(road.id + " surface " + i);
          }
          pos.set(x, height, z);
          rails.resolve(pos, 1.45, velocity.set(0, 0, 0), height);
          if (Math.hypot(pos.x - x, pos.z - z) > 0.01) faults.add(road.id + " guardrail " + i);
        }
      }
    }
    rails.mesh.dispose();
    expect([...faults]).toEqual([]);
  });
});
