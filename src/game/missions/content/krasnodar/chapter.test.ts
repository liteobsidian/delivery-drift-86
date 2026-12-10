import { expect, it } from "vitest";
import { RaceLine } from "../../../race/rivals";
import { K05_ROUTE } from "./layout";
import { KRASNODAR_PACKAGE } from "./package";

it("publishes the six Krasnodar events and a separate club sprint", () => {
  expect(KRASNODAR_PACKAGE.storyCards.map(card => card.mission.missionId)).toEqual(["K01", "K02", "K03", "K04", "K05", "K06"]);
  expect(KRASNODAR_PACKAGE.rematchCards.map(card => card.mission.missionId)).toEqual(["RM-K-SP", "RM-K-TD"]);
  const final = KRASNODAR_PACKAGE.storyCards.at(-1)!;
  expect(final.route.gates!.filter(gate => gate.id.startsWith("k06-split"))).toHaveLength(2);
  expect(final.route.gates!.some(gate => gate.center.y > 1)).toBe(true);
});

it("links two opposite tandem bends within a compact run", () => {
  const { line: points, gates, arcs } = K05_ROUTE;
  const line = new RaceLine(points);
  const gate = (id: string) => gates.find(gate => gate.id === id)!;
  const grid = line.project(gate("k05-grid").center).s;
  const finish = line.project(gate("k05-finish").center).s;
  expect(finish - grid).toBeLessThan(150);
  const sweep = arcs.map(({ entry, exit }) => {
    const from = gate(entry).forwardXZ, to = gate(exit).forwardXZ;
    return Math.atan2(from.x * to.z - from.z * to.x, from.x * to.x + from.z * to.z);
  });
  expect(sweep[0]).toBeGreaterThan(Math.PI / 4);
  expect(sweep[1]).toBeLessThan(-Math.PI / 4);
});
