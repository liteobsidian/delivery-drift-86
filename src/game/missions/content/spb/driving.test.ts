import { qa02Car, registerQA02 } from "../../qa/release-matrix";
import { expect, it } from "vitest";
import { Car } from "../../../car";
import { BuildingSpatialIndex } from "../../../building-spatial-index";
import { generateCityBuildingSites } from "../../../city-building-layout";
import { DT, SEASON_STARTER_CAR } from "../../../config";
import { MovableBridge } from "../../../movable-bridge";
import { CompetitionDriving, type TandemPassReport } from "../../../race/competition-driving";
import { RaceLine, ScriptedRival } from "../../../race/rivals";
import type { SprintState } from "../../../race/sprint";
import { RoadSpatialIndex } from "../../../road-spatial-index";
import { Traffic } from "../../../traffic";
import { COAST } from "../../../vehicle/drive-command";
import { World } from "../../../world";
import { advanceCampaign, arriveChapter } from "../../campaign";
import { activeDeliveryStops } from "../../delivery";
import { GateProgress } from "../../gates";
import { SeasonDriving } from "../../season-driving";
import { SeasonRun } from "../../season-run";
import { compileRunPlan } from "../registry";
import type { PointXZ, RaceResult, Violation } from "../../types";
import { applySettlement } from "../../../profile/settlement";
import { newProfile } from "../../../profile/model";
import { SPB_COMPETITIONS } from "./competition";
import { SPB_DELIVERIES } from "./delivery";
import { SPB_LAYOUT, SPB_ROADS as roads } from "./layout";
import { SPB_WET_PATCHES } from "./weather";

const roadIndex = new RoadSpatialIndex(SPB_LAYOUT);
const obstacles = [...generateCityBuildingSites(SPB_LAYOUT, roadIndex), ...SPB_LAYOUT.landmarks.map(site => ({ ...site, height: 6 })),
  ...SPB_LAYOUT.barriers!.map(site => ({ ...site, height: 1.35 }))];
const world: World = Object.assign(Object.create(World.prototype), {
  layout: SPB_LAYOUT, perimeter: SPB_LAYOUT.bounds, roadIndex, bridge: new MovableBridge(SPB_LAYOUT.movableBridge!),
  buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
    const radius = Math.hypot(site.width, site.depth) / 2;
    return { minX: site.x - radius, maxX: site.x + radius, minZ: site.z - radius, maxZ: site.z + radius, topY: site.height,
      collisionRect: { x: site.x, z: site.z, width: site.width, depth: site.depth, rotation: site.rotation } };
  })),
  deckSites: [], puddles: SPB_WET_PATCHES, cobbles: [], ramps: [], lights: [], knockStreetLamp: () => null,
});
const body = (car: Car) => ({ carId: car.spec.id, hp: car.hp, maxHp: 100, wrecked: car.wrecked });
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const line = (points: readonly PointXZ[]) => new RaceLine(points.filter((p, i) => !i || p.x !== points[i - 1].x || p.z !== points[i - 1].z));

function deliveryPlan(index: number, alternative: boolean, display: boolean) {
  const { route, mission } = SPB_DELIVERIES[index];
  if (mission.family !== "delivery") throw new Error("Missing delivery");
  const bay = (stop: number) => mission.rules.stops[stop].bay;
  if (index === 0) {
    return [line([route.spawn, ...roads.depot.points.slice(2),
      ...(alternative ? roads.bypass.points.slice(1) : [...roads.southRamp.points.slice(1), ...roads.bridge.points.slice(1), ...roads.northRamp.points.slice(1)]),
      ...roads.quay.points.slice(1), ...(display ? roads.show : roads.showBypass).points.slice(1), bay(0)])];
  }
  if (index === 1) return [
    line([route.spawn, ...roads.palaceStart.points.slice(1), ...(alternative ? roads.printQuay : roads.palaceStreet).points.slice(1), bay(0)]),
    line([bay(0), ...roads.printStops.points.slice(1), bay(1)]),
  ];
  if (alternative) return [line([route.spawn, ...roads.stageStart.points.slice(1), ...roads.stageQuay.points.slice(1, -1), mission.rules.routeStops!.stops[0].bay])];
  return [
    line([route.spawn, ...roads.stageStart.points.slice(1), ...roads.stageYard.points.slice(1, 4), bay(0)]),
    line([bay(0), ...roads.stageYard.points.slice(4, 5), bay(1)]),
  ];
}

function delivery(index: number, alternative: boolean, display = false): RaceResult {
  const card = SPB_DELIVERIES[index], { route, mission } = card;
  if (mission.family !== "delivery") throw new Error("Missing delivery");
  const car = qa02Car(SEASON_STARTER_CAR);
  const traffic = new Traffic(world, car.pos);
  const drive = new SeasonDriving();
  const gateProgress = new GateProgress(route.gates!, route.firstGates!);
  const run = new SeasonRun(card.mission.missionId, compileRunPlan(card, { carId: car.spec.id, tune: {} }), body(car));
  const planned = deliveryPlan(index, alternative, display);
  world.bridge!.reset();
  car.resetPose(route.spawn.x, route.spawn.z, route.spawn.heading);
  traffic.resetForPlayer(car.pos, route.trafficSeed);
  for (let tick = 0; tick < 180; tick++) run.tickCountdown();
  const crossed: string[] = [];
  let result: RaceResult | undefined;
  let segment = 0, priorStop = 0, maxY = 0;
  let waiting = 0;
  const trace: unknown[] = [];
  for (let tick = 0; tick < mission.rules.timeLimit * 60 && !result; tick++) {
    world.bridge!.update(DT);
    const stopIndex = run.state.delivery!.stopIndex;
    if (stopIndex !== priorStop) segment = 0;
    priorStop = stopIndex;
    const goal = activeDeliveryStops(mission.rules, run.state.delivery?.gates)[stopIndex];
    const driveLine = planned[stopIndex];
    const finish = driveLine.stations.at(-1)!;
    const station = driveLine.project(car.pos, Math.max(0, segment - 1), Math.min(driveLine.points.length - 2, segment + 2));
    segment = station.index;
    const target = driveLine.at(Math.min(finish, station.s + 3 + car.speed * 0.25));
    const distance = Math.hypot(car.pos.x - driveLine.points.at(-1)!.x, car.pos.z - driveLine.points.at(-1)!.z);
    const drift = display && car.pos.x > -64 && car.pos.x < -40 && car.pos.z < 92 ? 0.42 : 0;
    const yaw = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading - drift;
    const error = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const near = finish - station.s < 6;
    const targetSpeed = near ? clamp(distance * 1.05, 0, 5) : Math.max(drift ? 10 : 4.5, (index === 1 ? 9.1 : 12) - 13 * Math.abs(error));
    const bridgeWait = index === 0 && !alternative && world.bridge!.status.closed && car.pos.z > -22 && car.pos.z < -5;
    if (bridgeWait) waiting++;
    const hold = near && distance < 1.1 || bridgeWait;
    const input = {
      ...COAST, handbrake: drift > 0 && car.speed > 7, steer: hold ? 0 : -clamp(error * 2.8, -1, 1),
      throttle: hold ? 0 : clamp((targetSpeed - car.speed) * 0.32, 0, 1),
      brake: hold ? 1 : clamp((car.speed - targetSpeed) * 0.4, 0, 1),
    };
    const { res, trafficHit, flooded, afterMovement } = drive.step(DT, input, car, world, traffic, () => true, () => {});
    const supported = !res.airborne && !car.isFlipping;
    const didMove = car.pos.x !== afterMovement.center.x || car.pos.z !== afterMovement.center.z;
    const gates = supported && !didMove && res.motion
      ? gateProgress.advance(res.motion.from, res.motion.to, { tick, kind: "drive",
        supportAt: (pos, edges) => world.roadSupportAt(pos.x, pos.z, pos.y, edges) }).map(event => event.gateId) : [];
    crossed.push(...gates);
    const slipAngle = Math.atan2(res.drift, Math.max(0.001, Math.abs(car.speed))) * 180 / Math.PI;
    const controlled = supported && car.speed > 5 && slipAngle >= 10 && slipAngle <= 55 && trafficHit <= 0 && res.impact === 0;
    const support = supported ? world.roadSupportAt(car.pos.x, car.pos.z, car.airY, [goal.bay.edgeId!]) : null;
    const violations: Violation[] = [];
    if (trafficHit > 0 && !run.state.violations.some(event => event.kind === "traffic-contact")) violations.push({ kind: "traffic-contact", source: "civilian" });
    if (res.offRoad && !run.state.violations.some(event => event.kind === "off-road")) violations.push({ kind: "off-road", source: "road-boundary" });
    result = run.step({ vehicle: body(car), position: { x: car.pos.x, z: car.pos.z, edgeId: support?.edgeId, layerId: support?.layerId ?? null },
      speed: car.vel.length(), cargo: Object.fromEntries(mission.rules.items.map(item => [item.id, car.cargo / 100])),
      show: { x: car.pos.x, z: car.pos.z, slipAngle, supported, gates, controlled }, gates, violations, flooded,
    });
    maxY = Math.max(maxY, car.airY);
    if (tick % 180 === 0) trace.push([tick / 60, +car.pos.x.toFixed(1), +car.pos.z.toFixed(1), +car.airY.toFixed(1), +car.cargo.toFixed(1)]);
  }
  const debug = JSON.stringify({ result: result?.reason, metrics: result?.metrics, violations: result?.violations.map(v => v.kind), crossed, trace, waiting });
  expect(result?.status, debug).toBe("completed");
  if (index === 0) {
    expect(crossed).toContain(alternative ? "p01-fixed" : "p01-west");
    expect(maxY).toBeCloseTo(alternative ? 5.2 : 6.4, 1);
    expect(waiting > 0).toBe(!alternative);
    expect(result?.lines.some(row => row.kind === "show-tip" && row.source === "carpenter"), debug).toBe(display);
  }
  if (index === 1) expect(result?.metrics.completedStops).toEqual(["print-shop-signed", "organizer-signed-copy"]);
  if (index === 2) expect(result?.metrics.completedStops).toEqual(alternative
    ? ["stage-quay-door"] : ["stage-stands-bay", "sealed-passes-bay"]);
  car.dispose();
  return result!;
}

function competition(index: number): RaceResult {
  const card = SPB_COMPETITIONS[index], scenario = card.route.competition!;
  const car = qa02Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const run = new SeasonRun(card.mission.missionId, compileRunPlan(card, { carId: car.spec.id, tune: {} }), body(car));
  world.bridge!.reset();
  for (let tick = 0; tick < 180; tick++) run.tickCountdown();
  const buildPilot = () => {
    if (scenario.family === "sprint") {
      return new ScriptedRival(race.line, { ...scenario.sprint, overtakes: [],
        speed: scenario.sprint.speed.map(speed => speed + 2.8),
        offset: scenario.sprint.offset.map((offset, i) => i <= 1 ? -5 : i >= 3 && i <= 6 ? 1 : offset - 1.4) });
    }
    const chasing = race.hudText.includes("Преследующий");
    const rival = chasing ? scenario.chase : scenario.lead;
    return new ScriptedRival(race.line, {
      ...rival, speed: rival.speed.map(speed => speed + (chasing ? index === 1 ? 2 : 0.6 : 0.38)),
      offset: rival.offset.map(offset => offset * 0.58),
      drift: scenario.lead.drift?.map((angle, point) => {
        if (index === 1 && chasing && point === 7) return 0.14;
        if (index === 1 && chasing && point === 12) return 0.22;
        return angle * (index === 2 && !chasing ? 1.29 : 1.17);
      }),
    });
  };
  let driver = buildPilot();
  let result: RaceResult | undefined;
  for (let tick = 0; tick < 180 * 60 && !result; tick++) {
    world.bridge!.update(DT);
    const grip = world.puddleAt(car.pos.x, car.pos.z, car.airY) ? 0.79 : 1;
    const frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, grip), world, false);
    if (frame.restartCountdown) {
      driver = buildPilot();
      for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, world, true);
    }
    result = run.step({ vehicle: { ...body(car), ...race.body }, position: { x: car.pos.x, z: car.pos.z, layerId: 0 },
      speed: car.speed, judge: frame.judge, deferCompetitionFailure: true });
  }
  const summary = result?.metrics;
  if (index === 0) {
    const scores = summary?.sprint as SprintState;
    expect(scores?.player.finish?.crossing.gateId, JSON.stringify(scores?.player)).toBe("p03-finish");
    expect(scores?.rival.finish?.crossing.gateId, JSON.stringify(scores?.rival)).toBe("p03-finish");
  } else {
    const passes = (summary?.tandem as TandemPassReport[][] | undefined)?.at(-1);
    expect(passes?.map(({ player, rival }) => [player.completed, rival.completed]), JSON.stringify(passes)).toEqual([[true, true], [true, true]]);
    expect(passes?.map(({ player }) => [player.role, player.perZone.every(zone => zone.requiredDrift)]), JSON.stringify(passes))
      .toEqual([["lead", true], ["chase", true]]);
  }
  expect(result?.status, JSON.stringify({ status: result?.status, reason: result?.reason,
    score: summary?.score, sprint: summary?.sprint && [(summary.sprint as SprintState).player.adjusted, (summary.sprint as SprintState).rival.adjusted], passes: (summary?.tandem as TandemPassReport[][] | undefined)?.at(-1),
  })).toBe("won");
  car.dispose();
  race.rival.dispose();
  return result!;
}

it.each([
  { id: "P01 west bridge", index: 0, alternative: false, show: false },
  { id: "P01 embankment bypass", index: 0, alternative: true, show: false },
  { id: "P01 embankment and paid display", index: 0, alternative: true, show: true },
  { id: "P02 narrow street", index: 1, alternative: false, show: false },
  { id: "P02 embankment", index: 1, alternative: true, show: false },
  { id: "P04 both numbered boxes", index: 2, alternative: false, show: false },
  { id: "P04 technical door", index: 2, alternative: true, show: false },
])("physically completes $id", ({ index, alternative, show }) => { delivery(index, alternative, show); });

it.each([0, 1, 2])("runs the physical night scenario %i", index => { competition(index); });

it("continues from Q06 through the wet P06 protocol with club-funded transport", () => {
  const profile = newProfile("spb-physical-campaign");
  profile.career.completedMissionIds = ["K", "S", "Q"].flatMap(prefix =>
    Array.from({ length: prefix === "Q" ? 5 : 6 }, (_, index) => `${prefix}0${index + 1}`));
  profile.career.invitationId = "Q01";
  const delta = advanceCampaign(profile.career, { missionId: "Q06", family: "sprint", status: "won",
    progress: { missionCompleted: "Q06" } });
  const arrival = arriveChapter(delta!.career, "invite:P01")!;
  profile.career = arrival.career;
  expect(arrival.eventId).toBe("P-A");
  const events = [arrival.eventId];

  const play = [() => delivery(0, true, true), () => delivery(1, false), () => competition(0), () => delivery(2, false), () => competition(1), () => competition(2)];
  for (const [index, run] of play.entries()) {
    const result = run();
    expect(result.missionId).toBe(`P0${index + 1}`);
    const next = advanceCampaign(profile.career, result)!;
    expect(next).toBeDefined();
    profile.career = next.career;
    if (next.eventId) events.push(next.eventId);
    const receipt = applySettlement(profile, result, false, true, { chapterCost: next.chapterCost });
    if (typeof receipt === "string") throw new Error(receipt);
    if (index === 5) {
      expect(receipt.lines).toContainEqual(expect.objectContaining({ kind: "club-cover", amount: 0 }));
      expect(receipt.walletDelta).toBe(32000 - 7000);
      const replay = applySettlement(profile, result, true, true, { chapterCost: next.chapterCost });
      expect(replay).toMatchObject({ lines: [], walletDelta: 0 });
    }
  }
  expect(events).toEqual(["P-A", "P-B", "P-C", "P-D"]);
  expect(profile.career.completedMissionIds).toHaveLength(24);
  expect(profile.career.pendingInvitationId).toBe("invite:Y01");
  expect(arriveChapter(profile.career, "invite:Y01")?.eventId).toBe("Y-A");
});

it("keeps the first physical contact in a failed P03 replay", () => {
  const scenario = SPB_COMPETITIONS[0].route.competition!;
  if (scenario.family !== "sprint") throw new Error("Missing P03");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const { x, z, heading } = scenario.rivalSpawn;
  car.resetPose(x, z + 4.1, heading);
  race.rival.vel.copy(race.rival.forwardVec).multiplyScalar(15);
  let frame;
  for (let tick = 0; tick < scenario.referenceTime * 2 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, COAST, world, false);
  }
  expect(frame?.judge?.status).toBe("failed");
  const replay = frame?.judge?.metrics.replay as import("../../../race/competition-driving").ReplayRun[];
  const contact = replay.find(item => item.label === "Первый контакт");
  expect(contact?.frames[0].player).toBeDefined();
  expect(contact?.frames[0].rival).toBeDefined();
  expect(contact?.marker?.x).toBeCloseTo(x, 0);
  expect(contact?.focusTick).toBeLessThan(12);
  car.dispose();
  race.rival.dispose();
});

registerQA02("spb", {
  P01: () => delivery(0, true),
  P02: () => delivery(1, false),
  P03: () => competition(0),
  P04: () => delivery(2, false),
  P05: () => competition(1),
  P06: () => competition(2),
});
