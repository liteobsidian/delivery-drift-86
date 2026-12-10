import { newProfile } from "../../../profile/model";
import { applyStoryCommand } from "../../../story/commands";
import { resolveScene } from "../../../story/resolve";
import { expect, it } from "vitest";
import { MovableBridge } from "../../../movable-bridge";
import { roadSupportAt } from "../../../road-support";
import { Vector3 } from "three";
import { activeDeliveryStops, evaluateDelivery } from "../../delivery";
import { validateContent } from "../validate";
import { SPB_PACKAGE } from "./package";
import { SPB_LAYOUT, SPB_ROADS } from "./layout";

it("publishes the six contracts and both replayable club formats in order", () => {
  expect(validateContent([SPB_PACKAGE])).toEqual([]);
  expect(SPB_PACKAGE.storyCards.map(card => card.mission.missionId)).toEqual(["P01", "P02", "P03", "P04", "P05", "P06"]);
  expect(SPB_PACKAGE.freeCards).toHaveLength(8);
  expect(SPB_PACKAGE.rematchCards).toHaveLength(2);
});

it("keeps the fixed bypass legal while the movable span is visibly raised", () => {
  const definition = SPB_LAYOUT.movableBridge!;
  const bridge = new MovableBridge(definition);
  const roadAt = (x: number, z: number) => roadSupportAt(bridge.navigationLayout(SPB_LAYOUT).roads, x, z, Infinity);
  expect(bridge.status).toEqual({ closed: true, seconds: 22 });
  expect(roadAt(-112, 6)).toBeNull();
  expect(roadAt(-43, 6)).toMatchObject({ height: 5.2, edgeId: SPB_ROADS.bypass.id });
  const position = new Vector3(-112, 6.4, -6.9);
  expect(bridge.collide(position, 1.5, new Vector3(0, 0, 7), position.y)).toBe(7);
  expect(position.z).toBeLessThan(-7);
  bridge.update(0);
  expect(bridge.status.seconds).toBe(22);
  for (let tick = 0; tick < 22 * 60; tick++) bridge.update(1 / 60);
  expect(bridge.status).toEqual({ closed: false, seconds: 16 });
  expect(roadAt(-112, 6)).toMatchObject({ height: 6.4, edgeId: SPB_ROADS.bridge.id });
  expect(bridge.collide(position, 1.5, new Vector3(0, 0, 7), position.y)).toBe(0);
  bridge.reset();
  expect(roadAt(-112, 6)).toBeNull();
});

it("P04 allows the quay delivery only after choosing its branch", () => {
  const mission = SPB_PACKAGE.storyCards[3].mission;
  if (mission.family !== "delivery") throw new Error("Missing P04");
  const { selectorGate, stops } = mission.rules.routeStops!;
  const state = { stopIndex: 0, holdTicks: 0, gates: new Set<string>() };
  const frame = {
    position: stops[0].bay, speed: 0, gates: stops[0].requiredGates,
    vehicle: { carId: "vaz2107turbo", hp: 100, maxHp: 100 }, cargo: { "stage-stands": 1, "sealed-passes": 1 },
  };
  for (let i = 0; i < 80; i++) expect(evaluateDelivery(state, frame, mission.rules)).toBeUndefined();
  expect(activeDeliveryStops(mission.rules, state.gates)).toHaveLength(2);
  frame.gates = [selectorGate, ...frame.gates!];
  for (let i = 0; i < 71; i++) expect(evaluateDelivery(state, frame, mission.rules)).toBeUndefined();
  expect(evaluateDelivery(state, frame, mission.rules)?.metrics.completedStops).toEqual(["stage-quay-door"]);
});

it.each(["include", "private"] as const)("P02 retains the %s photo permission in a reloaded profile", option => {
  const profile = newProfile("spb-photo-permission");
  profile.story.eventIds.push("K-D", "P-B", "P-D");
  expect(applyStoryCommand(profile, { sceneId: "K-D", sceneVersion: 1, opId: "original-consent", kind: "choose",
    beatId: "choice", key: "publicPhoto", option })).toBe(true);
  const reloaded = JSON.parse(JSON.stringify(profile)) as typeof profile;
  expect(reloaded.story.choices.publicPhoto).toBe(option);
  expect(resolveScene("P-B", reloaded)?.beats[0].line).toMatch(option === "include"
    ? /разрешение на публикацию/i : /в закрытом конверте/);
  expect(resolveScene("P-D", reloaded)?.beats[0].line).toMatch(/оба проезда целиком/i);
  expect(applyStoryCommand(reloaded, { sceneId: "K-D", sceneVersion: 1, opId: "overwrite-consent", kind: "choose",
    beatId: "choice", key: "publicPhoto", option: option === "include" ? "private" : "include" })).toBe(false);
});
