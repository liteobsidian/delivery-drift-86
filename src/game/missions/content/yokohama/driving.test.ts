import { expect, it } from "vitest";

import { BuildingSpatialIndex } from "../../../building-spatial-index";
import { generateCityBuildingSites } from "../../../city-building-layout";
import { DT, SEASON_STARTER_CAR } from "../../../config";
import { CompetitionDriving, type TandemPassReport } from "../../../race/competition-driving";
import type { SprintState } from "../../../race/sprint";
import { RoadSpatialIndex } from "../../../road-spatial-index";
import { Traffic } from "../../../traffic";
import { COAST } from "../../../vehicle/drive-command";
import { World } from "../../../world";
import { advanceCampaign, arriveChapter } from "../../campaign";
import { compileRunPlan } from "../registry";
import { qa02Car, registerQA02 } from "../../qa/release-matrix";
import { GateProgress } from "../../gates";
import { SeasonDriving } from "../../season-driving";
import type { SeasonCard } from "../../season-entry";
import { SeasonRun } from "../../season-run";
import type { RaceResult, Violation } from "../../types";
import { YOKOHAMA_PACKAGE } from "./package";
import { terminal, YOKOHAMA_LAYOUT } from "./layout";
import { createPortCompetitionPilot, createPortDeliveryPilot, type DeliveryMode } from "./acceptance-pilot";
import { TerminalWindow } from "./terminal";

function headlessWorld() {
  const layout = YOKOHAMA_LAYOUT;
  const roadIndex = new RoadSpatialIndex(layout);
  const obstacles = [...generateCityBuildingSites(layout, roadIndex), ...layout.landmarks,
    ...layout.portSites.filter(s => s.kind === "container-yard" || s.kind === "warehouse"), ...layout.barriers!];
  const world: World = Object.assign(Object.create(World.prototype), {
    layout, perimeter: layout.bounds, roadIndex,
    deckSites: layout.portSites.filter(site => site.kind === "pier"),
    terminal: new TerminalWindow(layout.terminalWindow!), lights: [], puddles: [], cobbles: [], ramps: [],
    knockStreetLamp: () => null,
    buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
      const rx = (Math.abs(Math.cos(site.rotation)) * site.width + Math.abs(Math.sin(site.rotation)) * site.depth) / 2;
      const rz = (Math.abs(Math.sin(site.rotation)) * site.width + Math.abs(Math.cos(site.rotation)) * site.depth) / 2;
      return { minX: site.x - rx, maxX: site.x + rx, minZ: site.z - rz, maxZ: site.z + rz, topY: 9,
        collisionRect: { x: site.x, z: site.z, width: site.width, depth: site.depth, rotation: site.rotation } };
    })),
  });
  return world;
}

const card = (id: string) => YOKOHAMA_PACKAGE.storyCards.find(candidate => candidate.mission.missionId === id)!;
function driveDelivery(id: string, mode: DeliveryMode) {
  const { route, mission } = card(id);
  if (mission.family !== "delivery") throw new Error("Expected delivery");
  const car = qa02Car(SEASON_STARTER_CAR);
  const world = headlessWorld();
  const gateState = world.terminal!;
  car.resetPose(route.spawn.x, route.spawn.z, route.spawn.heading);
  const traffic = new Traffic(world, car.pos);
  traffic.resetForPlayer(car.pos, route.trafficSeed);
  const plan = compileRunPlan(card(id), { carId: car.spec.id, tune: {} });
  const body = () => ({ carId: car.spec.id, maxHp: 100, hp: car.hp });
  const run = new SeasonRun(id, plan, body());
  for (let tick = 0; tick < 180; tick++) run.tickCountdown();
  const gates = new GateProgress(route.gates!, route.firstGates!);
  const delivery = new SeasonDriving();
  const { stops, timeLimit, items } = mission.rules;
  const pilot = createPortDeliveryPilot(card(id), mode);
  let result: RaceResult | undefined;
  let height = 0;
  const trace: unknown[] = [];
  const crossed: string[] = [];
  for (let tick = 0; tick < timeLimit * 60 && !result; tick++) {
    gateState.update(DT);
    const stopIndex = run.state.delivery?.stopIndex ?? 0;
    const stop = stops[stopIndex];
    const command = pilot(car, stopIndex, gateState.status.closed);
    const { afterMovement, res, wrongWay, trafficHit, flooded } = delivery.step(DT, command,
      car, world, traffic, () => true, () => {}, route.wrongWayCorridor);
    const supported = !res.airborne && !car.isFlipping;
    const stable = car.pos.x === afterMovement.center.x && car.pos.z === afterMovement.center.z;
    const passed = supported && stable && res.motion ? gates.advance(res.motion.from, res.motion.to, {
      tick: tick + 1, kind: "drive",
      supportAt: (pos, edges) => gateState.status.closed && edges.includes(terminal.id) ? null : world.roadSupportAt(pos.x, pos.z, pos.y, edges),
    }).map(gate => gate.gateId) : [];
    crossed.push(...passed);
    const violations: Violation[] = [];
    if (trafficHit > 0 && !run.state.violations.some(event => event.kind === "traffic-contact")) violations.push({ kind: "traffic-contact", source: "civilian" });
    if (wrongWay && !run.state.violations.some(event => event.kind === "wrong-way")) violations.push({ kind: "wrong-way", source: wrongWay });
    if (res.offRoad && !run.state.violations.some(event => event.kind === "off-road")) violations.push({ kind: "off-road", source: "road-boundary" });
    const support = supported ? world.roadSupportAt(car.pos.x, car.pos.z, car.airY, stop.bay.edgeId ? [stop.bay.edgeId] : undefined) : null;
    const slipAngle = Math.atan2(res.drift, Math.max(0.001, Math.abs(car.speed))) * 180 / Math.PI;
    result = run.step({ vehicle: body(), position: { x: car.pos.x, z: car.pos.z, layerId: support?.layerId ?? null, edgeId: support?.edgeId },
      speed: car.vel.length(), cargo: Object.fromEntries(items.map(item => [item.id, car.cargo / 100])), flooded,
      gates: passed, violations, show: { x: car.pos.x, z: car.pos.z, slipAngle, supported, gates: passed,
        controlled: supported && car.speed > 5 && slipAngle >= 10 && slipAngle <= 55 && trafficHit <= 0 && res.impact === 0 } });
    height = Math.max(height, car.airY);
    if (tick % 120 === 0) trace.push([tick / 60, +car.pos.x.toFixed(1), +car.pos.z.toFixed(1), +car.speed.toFixed(1), +car.cargo.toFixed(1)]);
  }
  car.dispose();
  traffic.dispose();
  expect(result?.status, JSON.stringify({ mode, id, reason: result?.reason, metrics: result?.metrics, crossed, trace })).toBe("completed");
  return { result: result!, crossed, height };
}

it.each([
  ["Y01", "boulevard", "y-port-boulevard"], ["Y01", "terminal", "y-port-terminal"], ["Y01", "show", "y-show-exit"],
  ["Y02", "overpass", "y-assembly-overpass"], ["Y02", "street", "y-assembly-street"],
  ["Y04", "boulevard", "y-port-boulevard"], ["Y04", "terminal", "y-port-terminal"],
] as const)("physically drives %s via %s", (id, mode, checkpoint) => {
  const { result, crossed, height } = driveDelivery(id, mode);
  expect(crossed).toContain(checkpoint);
  expect(result.elapsedTicks).toBeGreaterThan(600);
  if (mode === "overpass") expect(height).toBeGreaterThan(3);
  if (mode === "show") expect(result.lines.map(line => line.kind), JSON.stringify(result.metrics)).toContain("show-tip");
});

function driveCompetition(id: string, inside = false): RaceResult {
  const world = headlessWorld();
  const mission = card(id);
  const car = qa02Car(SEASON_STARTER_CAR);
  const scenario = mission.route.competition!;
  const race = new CompetitionDriving(scenario, car);
  const plan = compileRunPlan(mission, { carId: car.spec.id, tune: {} });
  const run = new SeasonRun(id, plan, { carId: car.spec.id, maxHp: 100, hp: car.hp });
  for (let tick = 0; tick < 180; tick++) run.tickCountdown();
  const pilotForRole = () => createPortCompetitionPilot(mission, race.hudText.includes("Преследующий"), inside, car.spec.id === "silvia");
  let pilot = pilotForRole();
  let restart = true;
  let result: RaceResult | undefined;
  for (let tick = 0; tick < mission.mission.rules.timeLimit * 60 && !result; tick++) {
    if (restart) {
      for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, world, true);
      pilot = pilotForRole();
    }
    const frame = race.step(DT, pilot.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
    restart = !!frame.restartCountdown;
    result = run.step({ vehicle: { carId: car.spec.id, maxHp: 100, ...race.body },
      position: { x: car.pos.x, z: car.pos.z, layerId: 0 }, speed: car.speed, judge: frame.judge, deferCompetitionFailure: true });
  }
  const metrics = result?.metrics;
  const sprint = metrics?.sprint as SprintState | undefined;
  const tandem = metrics?.tandem as TandemPassReport[][] | undefined;
  const diagnostic = JSON.stringify({ id, x: car.pos.x, z: car.pos.z, reason: result?.reason,
    raw: [sprint?.player.raw, sprint?.rival.raw], gates: [sprint?.player.splits.map(split => split.gateId), sprint?.rival.splits.map(split => split.gateId)],
    pairs: tandem?.map(pair => pair.map(pass => [pass.player.score, pass.rival.score, pass.player.faults, pass.rival.faults])) });
  race.rival.dispose();
  car.dispose();
  expect(result?.status, diagnostic).toBe("won");
  if (scenario.family === "tandem") expect(tandem![0].map(pass => pass.player.role)).toEqual(["chase", "lead"]);
  if (scenario.family === "sprint") {
    expect(sprint!.player.raw!, diagnostic).toBeGreaterThan(25);
    expect(sprint!.rival.raw, diagnostic).toBeDefined();
    if (id === "Y06") expect(sprint!.player.splits.map(split => split.gateId)).toContain(inside ? "y06-inside" : "y06-outside");
  }
  return result!;
}

it.each([["Y03", false], ["Y05", false], ["Y06", true], ["Y06", false]] as const)(
  "physically wins %s (inside route %s), recording both pilots",
  (id, inside) => { driveCompetition(id, inside); },
);

it("uses the Y06 physical result for the invitation to Tokyo", () => {
  const completion = [...["K", "S", "Q", "P"].flatMap(prefix => [1, 2, 3, 4, 5, 6].map(number => `${prefix}0${number}`)),
    "Y01", "Y02", "Y03", "Y04", "Y05"];
  const progress = advanceCampaign({ completedMissionIds: completion, invitationId: "Y01" }, driveCompetition("Y06", true));
  expect(progress?.career.pendingInvitationId).toBe("invite:T01");
  expect(progress?.eventId).toBe("Y-D");
  expect(arriveChapter(progress!.career, "invite:T01")?.eventId).toBe("T-A");
});

registerQA02("yokohama", {
  Y01: () => driveDelivery("Y01", "boulevard"),
  Y02: () => driveDelivery("Y02", "street"),
  Y03: () => driveCompetition("Y03"),
  Y04: () => driveDelivery("Y04", "boulevard"),
  Y05: () => driveCompetition("Y05"),
  Y06: () => driveCompetition("Y06", true),
});
