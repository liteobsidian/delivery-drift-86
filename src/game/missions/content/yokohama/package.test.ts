import { expect, it } from "vitest";
import { Vector3 } from "three";
import { YOKOHAMA_PACKAGE } from "./package";
import { TerminalWindow } from "./terminal";

it("publishes the six port missions, four scenes, eight jobs and two Ken/Mika rematches", () => {
  expect(YOKOHAMA_PACKAGE.trafficSide).toBe("left");
  expect(YOKOHAMA_PACKAGE.layout.trafficSide).toBe("left");
  expect(YOKOHAMA_PACKAGE.storyCards.map(card => card.mission.missionId)).toEqual(["Y01", "Y02", "Y03", "Y04", "Y05", "Y06"]);
  expect(YOKOHAMA_PACKAGE.scenes).toEqual(["Y-A", "Y-B", "Y-C", "Y-D"]);
  expect(YOKOHAMA_PACKAGE.freeCards).toHaveLength(8);
  expect(YOKOHAMA_PACKAGE.rematchCards.map(card => card.mission.missionId)).toEqual(["RM-Y-SP", "RM-Y-TD"]);
  for (const id of ["Y01", "Y04"]) {
    const { route } = YOKOHAMA_PACKAGE.storyCards.find(card => card.mission.missionId === id)!;
    expect(route.crossingAlternatives).toBeDefined();
    for (const gate of [route.crossingAlternatives!.level, route.crossingAlternatives!.bypass]) {
      expect(route.gates!.some(candidate => candidate.id === gate)).toBe(true);
    }
  }
});

it("closes and opens the port access on simulation ticks and removes only the restricted edge from navigation", () => {
  const layout = YOKOHAMA_PACKAGE.layout;
  const terminal = new TerminalWindow(layout.terminalWindow!);
  expect(terminal.status.closed).toBe(true);
  expect(terminal.navigationLayout(layout).roads.some(road => road.id === terminal.definition.levelRoadId)).toBe(false);
  terminal.update(terminal.definition.closedSeconds);
  expect(terminal.status.closed).toBe(false);
  expect(terminal.navigationLayout(layout)).toBe(layout);
  terminal.reset();
  expect(terminal.status.closed).toBe(true);
});


it("physically stops a car crossing the lowered terminal arm and admits the same approach in its open window", () => {
  const terminal = new TerminalWindow(YOKOHAMA_PACKAGE.layout.terminalWindow!);
  const { x, z, heading } = terminal.definition;
  const dir = new Vector3(Math.sin(heading), 0, Math.cos(heading));
  const position = new Vector3(x, 0, z).addScaledVector(dir, -0.5);
  const velocity = dir.clone().multiplyScalar(15);
  expect(terminal.collide(position, 1.5, velocity, 0)).toBeCloseTo(15, 5);
  expect(terminal.onApproach(position)).toBe(true);
  expect(velocity.dot(dir)).toBeLessThan(0);
  terminal.update(terminal.definition.closedSeconds);
  position.set(x, 0, z);
  velocity.copy(dir).multiplyScalar(15);
  expect(terminal.collide(position, 1.5, velocity, 0)).toBe(0);
  expect(velocity.dot(dir)).toBeCloseTo(15, 5);
});
