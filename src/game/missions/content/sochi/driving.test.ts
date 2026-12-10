import { qa02Car, registerQA02 } from "../../qa/release-matrix";
import { expect, it } from "vitest";
import { Car } from "../../../car";
import { SeasonRun } from "../../season-run";
import { SeasonDriving } from "../../season-driving";
import { GateProgress } from "../../gates";
import { compileRunPlan, getBoardSlots, getStoryCard } from "../registry";
import { advanceCampaign, arriveChapter, getMissionAccess } from "../../campaign";
import { balance, newProfile } from "../../../profile/model";
import { applySettlement } from "../../../profile/settlement";
import { settleAttempt } from "../../settle";
import type { JudgeOutcome } from "../../types";
import type { PointXZ, RaceResult, Violation } from "../../types";
import { SOCHI_DELIVERIES } from "./delivery";
import { Traffic } from "../../../traffic";
import { generateCityBuildingSites } from "../../../city-building-layout";
import { BuildingSpatialIndex } from "../../../building-spatial-index";
import { DT, SEASON_STARTER_CAR } from "../../../config";
import { CompetitionDriving, type TandemPassReport } from "../../../race/competition-driving";
import { RaceLine, ScriptedRival } from "../../../race/rivals";
import type { SprintState } from "../../../race/sprint";
import { RoadSpatialIndex } from "../../../road-spatial-index";
import { COAST } from "../../../vehicle/drive-command";
import { World } from "../../../world";
import { SOCHI_COMPETITIONS } from "./competition";
import { SOCHI_LAYOUT, SOCHI_ROADS } from "./layout";
import { SOCHI_WET_PATCHES } from "./terrain";

const roadIndex = new RoadSpatialIndex(SOCHI_LAYOUT);
const obstacles = [...generateCityBuildingSites(SOCHI_LAYOUT, roadIndex), ...SOCHI_LAYOUT.landmarks];
const world: World = Object.assign(Object.create(World.prototype), {
  layout: SOCHI_LAYOUT, perimeter: SOCHI_LAYOUT.bounds, roadIndex,
  deckSites: [], buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
    const rx = (Math.abs(Math.cos(site.rotation)) * site.width + Math.abs(Math.sin(site.rotation)) * site.depth) / 2;
    const rz = (Math.abs(Math.sin(site.rotation)) * site.width + Math.abs(Math.cos(site.rotation)) * site.depth) / 2;
    return { minX: site.x - rx, maxX: site.x + rx, minZ: site.z - rz, maxZ: site.z + rz, topY: 9,
      collisionRect: { x: site.x, z: site.z, width: site.width, depth: site.depth, rotation: site.rotation } };
  })),
  puddles: SOCHI_WET_PATCHES, cobbles: [], ramps: [], lights: [], knockStreetLamp: () => null,
});

it("makes the wet downhill braking distance longer on the same road section", () => {
  const patch = SOCHI_WET_PATCHES[3];
  const stop = (wet: boolean) => {
    const car = new Car(SEASON_STARTER_CAR);
    const y = world.roadSupportAt(patch.x, patch.z, Infinity)!.height;
    car.resetPose(patch.x, patch.z, Math.atan2(patch.dx, patch.dz), y);
    car.vel.copy(car.forwardVec).multiplyScalar(14);
    const terrain = wet ? world : Object.assign(Object.create(world), { puddles: [] });
    for (let tick = 0; tick < 240 && car.speed > 0.1; tick++) car.step(DT, { ...COAST, brake: 1 }, terrain);
    const distance = Math.hypot(car.pos.x - patch.x, car.pos.z - patch.z);
    car.dispose();
    return distance;
  };
  expect(stop(true)).toBeGreaterThan(stop(false) * 1.15);
  expect(world.roadSupportAt(SOCHI_ROADS.upper.points[3].x, SOCHI_ROADS.upper.points[3].z, Infinity)?.height).toBeCloseTo(10.4);
});

function sprint(): JudgeOutcome {
  const scenario = SOCHI_COMPETITIONS[0].route.competition!;
  if (scenario.family !== "sprint") throw new Error("Missing S03");
  const car = qa02Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const script = { ...scenario.sprint, speed: scenario.sprint.speed.map(speed => speed + 1.8),
    offset: scenario.sprint.offset.map((offset, index) => index < 2 ? -5 : offset - 2.8), overtakes: [] };
  const driver = new ScriptedRival(race.line, script);
  let frame;
  for (let tick = 0; tick < 76 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false,
      world.puddleAt(car.pos.x, car.pos.z, car.airY) ? 0.79 : 1), world, false);
  }
  const scores = frame?.judge?.metrics.sprint as SprintState;
  expect(scores?.player.finish?.crossing.gateId, JSON.stringify(scores?.player)).toBe("s03-finish");
  expect(scores?.rival.finish?.crossing.gateId, JSON.stringify(scores?.rival)).toBe("s03-finish");
  expect(frame?.judge?.status).toBe("won");
  car.dispose();
  race.rival.dispose();
  return frame!.judge!;
}

it("runs the same descent gates for Nika and the player", sprint);

function tandem(card: 1 | 2, skipSecondArc = false): JudgeOutcome {
  const [first, second] = card === 1 ? ["lead", "chase"] : ["chase", "lead"];
  const scenario = SOCHI_COMPETITIONS[card].route.competition!;
  if (scenario.family !== "tandem") throw new Error("Missing tandem");
  const car = qa02Car(SEASON_STARTER_CAR);
  const reference = skipSecondArc ? {
    ...scenario, lead: { ...scenario.lead, drift: scenario.lead.drift?.map(() => 0) },
    chase: { ...scenario.chase, drift: scenario.chase.drift?.map(() => 0) },
  } : scenario;
  const race = new CompetitionDriving(reference, car);
  const script = () => {
    const chasing = race.hudText.includes("Преследующий");
    const rival = chasing ? scenario.chase : scenario.lead;
    return {
      ...rival, speed: rival.speed.map(speed => speed + (chasing ? card === 2 ? 0.55 : 2 : card === 2 ? 0.65 : 0.35)),
      offset: rival.offset.map(offset => offset * 0.53),
      drift: scenario.lead.drift?.map((angle, index) => {
        if (skipSecondArc && index >= 7) return 0;
        if (card === 1 && chasing && index === 7) return 0.14;
        if (card === 1 && chasing && index === 12) return 0.23;
        return angle * (card === 2 && !chasing ? 1.4 : 1.23);
      }),
    };
  };
  let driver = new ScriptedRival(race.line, script());
  let frame;
  for (let tick = 0; tick < 180 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
    if (frame.restartCountdown) {
      driver = new ScriptedRival(race.line, script());
      for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, world, true);
    }
  }
  const pairs = frame?.judge?.metrics.tandem as TandemPassReport[][] | undefined;
  const reports = pairs?.[0]?.map(pass => [pass.player, pass.rival]);
  expect(reports?.map(([player]) => player.role), JSON.stringify(reports)).toEqual([first, second]);
  expect(reports?.map(([player, rival]) => [player.completed, rival.completed]), JSON.stringify(reports)).toEqual([[true, true], [true, true]]);
  expect(reports?.map(([player]) => player.perZone.map(zone => zone.requiredDrift)), JSON.stringify(reports))
    .toEqual([[true, !skipSecondArc], [true, !skipSecondArc]]);
  expect(frame?.judge?.status, JSON.stringify(reports)).toBe(skipSecondArc ? "lost" : "won");
  if (skipSecondArc) {
    expect(frame?.judge?.reason).toBe("required-arcs");
    expect(reports?.[0][0].perZone[0].driftSeconds).toBeGreaterThan(2);
  }
  car.dispose();
  race.rival.dispose();
  return frame!.judge!;
}

it("judges both physical S05 roles and both mandatory arcs", () => tandem(1));
it("judges S06 chase first and lead second on both mandatory arcs", () => tandem(2));
it("rejects a higher-scoring S05 attempt even after a strong first arc", () => tandem(1, true));

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
function deliveryLine(cardIndex: number, alternate: boolean, display: boolean, spawn: PointXZ, bay: PointXZ) {
  const { lower, upper, terrace, tech, techShortcut, techAccess, depot, show, bypass, photoBay } = SOCHI_ROADS;
  const branch = alternate ? upper.points : lower.points;
  const joined = (a: PointXZ[], b: PointXZ[]) => [...a, ...b.slice(1)];
  let points: PointXZ[];
  if (cardIndex === 0) {
    points = alternate
      ? [...upper.points.slice(0, 5), ...techShortcut.points.slice(1), ...tech.points.slice(0, 4).reverse(), ...terrace.points.slice(4, 5)]
      : [...joined(branch, terrace.points).slice(0, -2)];
  } else if (cardIndex === 1) {
    points = [...branch, depot.points[1], ...(display ? show : bypass).points.slice(1), photoBay.points[0]];
  } else {
    points = alternate
      ? [...upper.points.slice(0, 5), ...techAccess.points.slice(1)]
      : [...joined(branch, terrace.points.slice(0, 4)), ...tech.points.slice(1, -1)];
  }
  return new RaceLine([spawn, ...points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.z !== points[i - 1].z), bay]);
}

function delivery(index: number, upper: boolean, show: boolean, branch: string): RaceResult {
  const { route, mission } = SOCHI_DELIVERIES[index];
  if (mission.family !== "delivery") throw new Error("Missing delivery");
  const car = qa02Car(SEASON_STARTER_CAR);
  const traffic = new Traffic(world, car.pos);
  const drive = new SeasonDriving();
  const gateProgress = new GateProgress(route.gates!, route.firstGates!);
  const body = () => ({ carId: car.spec.id, hp: car.hp, maxHp: 100, wrecked: car.wrecked });
  const card = SOCHI_DELIVERIES[index];
  const run = new SeasonRun(card.mission.missionId, compileRunPlan(card, { carId: car.spec.id, tune: {} }), body());
  const stop = mission.rules.stops[0];
  const line = deliveryLine(index, upper, show, route.spawn, stop.bay);
  const finish = line.stations.at(-1)!;
  car.resetPose(route.spawn.x, route.spawn.z, route.spawn.heading);
  traffic.resetForPlayer(car.pos, route.trafficSeed);
  for (let tick = 0; tick < 180; tick++) run.tickCountdown();
  const crossed: string[] = [];
  let result: RaceResult | undefined;
  let segment = 0;
  let maxY = 0;
  let activeDrift = false;
  const trace: unknown[] = [];
  for (let tick = 0; tick < mission.rules.timeLimit * 60 && !result; tick++) {
    const station = line.project(car.pos, Math.max(0, segment - 1), Math.min(line.points.length - 2, segment + 2));
    segment = station.index;
    const distance = Math.hypot(car.pos.x - stop.bay.x, car.pos.z - stop.bay.z);
    const target = line.at(Math.min(finish, station.s + 3 + car.speed * 0.25));
    const drift = show && car.pos.x > 70 && car.pos.z < 17 ? 0.43 : 0;
    const yaw = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading - drift;
    const error = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const near = finish - station.s < 6;
    const targetSpeed = near ? clamp(distance * 1.1, 0, 5) : Math.max(drift ? 10 : 4.5, (upper ? 12 : 9.3) - 13 * Math.abs(error));
    const hold = near && distance < 1;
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
    activeDrift ||= controlled && drift !== 0;
    const surface = supported ? world.roadSupportAt(car.pos.x, car.pos.z, car.airY, [stop.bay.edgeId!]) : null;
    const violations: Violation[] = [];
    if (trafficHit > 0 && !run.state.violations.some(event => event.kind === "traffic-contact")) violations.push({ kind: "traffic-contact", source: "civilian" });
    if (res.offRoad && !run.state.violations.some(event => event.kind === "off-road")) violations.push({ kind: "off-road", source: "road-boundary" });
    result = run.step({
      vehicle: body(), position: { x: car.pos.x, z: car.pos.z, edgeId: surface?.edgeId, layerId: surface?.layerId ?? null },
      speed: car.vel.length(), cargo: Object.fromEntries(mission.rules.items.map(item => [item.id, car.cargo / 100])),
      show: { x: car.pos.x, z: car.pos.z, slipAngle, supported, gates, controlled }, gates, violations, flooded,
    });
    maxY = Math.max(maxY, car.airY);
    if (tick % 180 === 0) trace.push([tick / 60, +car.pos.x.toFixed(1), +car.pos.z.toFixed(1), +car.airY.toFixed(1), +car.cargo.toFixed(1)]);
  }
  const debug = JSON.stringify({ result: result?.reason, metrics: result?.metrics, violations: result?.violations.map(v => v.kind), crossed, trace, activeDrift });
  expect(result?.status, debug).toBe("completed");
  expect(crossed).toContain(branch);
  expect(maxY).toBeGreaterThan(upper ? 8 : 0.6);
  expect(result?.lines.some(line => line.kind === "show-tip" && line.source === "dasha" && line.amount > 0), debug).toBe(show);
  car.dispose();
  return result!;
}

it.each([
  { mission: "S01", index: 0, upper: false, show: false, branch: "s01-lower" },
  { mission: "S01", index: 0, upper: true, show: false, branch: "s01-upper" },
  { mission: "S02", index: 1, upper: false, show: false, branch: "s02-lower" },
  { mission: "S02", index: 1, upper: false, show: true, branch: "s02-lower" },
  { mission: "S02", index: 1, upper: true, show: false, branch: "s02-upper" },
  { mission: "S02", index: 1, upper: true, show: true, branch: "s02-upper" },
  { mission: "S04", index: 2, upper: false, show: false, branch: "s04-main" },
  { mission: "S04", index: 2, upper: true, show: false, branch: "s04-access" },
])("physically completes $mission by $branch (paid show = $show)", ({ index, upper, show, branch }) => {
  delivery(index, upper, show, branch);
});

it("continues from K06, settles every physical Sochi result in order and opens Kazan", () => {
  const profile = newProfile("sochi-physical-campaign");
  profile.career.completedMissionIds = ["K01", "K02", "K03", "K04", "K05"];
  const entry = advanceCampaign(profile.career, { missionId: "K06", family: "sprint", status: "won",
    progress: { missionCompleted: "K06" } });
  expect(entry?.career.pendingInvitationId).toBe("invite:S01");
  expect(getMissionAccess(entry!.career, "S01").kind).toBe("locked");
  const arrival = arriveChapter(entry!.career, "invite:S01")!;
  profile.career = arrival.career;
  expect(arrival.eventId).toBe("S-A");
  expect(getBoardSlots(profile.career, "sochi").map(slot => slot.templateId)).toEqual(["FW-S-OA", "FW-S-FA"]);
  const unlocked = getBoardSlots({ ...profile.career, creditsCompleted: true }, "sochi");
  expect(unlocked.filter(slot => slot.launch === "free")).toHaveLength(8);
  expect(unlocked.filter(slot => slot.launch === "rematch").map(slot => slot.templateId)).toEqual(["RM-S-SP", "RM-S-TD"]);

  const competitions = (id: string, outcome: JudgeOutcome): RaceResult => {
    const card = getStoryCard(id)!;
    const vehicle = { carId: SEASON_STARTER_CAR.id, hp: 100, maxHp: 100 };
    return settleAttempt(compileRunPlan(card, { carId: vehicle.carId, tune: {} }), {
      attemptId: id, status: outcome.status, reason: outcome.reason, elapsedTicks: outcome.eventTick,
      metrics: outcome.metrics, violations: [], vehicle,
    });
  };
  const ids = ["S01", "S02", "S03", "S04", "S05", "S06"];
  const play = [
    () => delivery(0, true, false, "s01-upper"),
    () => delivery(1, true, true, "s02-upper"),
    () => competitions("S03", sprint()),
    () => delivery(2, false, false, "s04-main"),
    () => competitions("S05", tandem(1)),
    () => competitions("S06", tandem(2)),
  ];
  const scenes = [arrival.eventId];
  for (const [index, run] of play.entries()) {
    expect(getMissionAccess(profile.career, ids[index]).kind).toBe("available");
    const result = run();
    expect(result.missionId).toBe(ids[index]);
    const next = advanceCampaign(profile.career, result)!;
    expect(next).toBeDefined();
    const before = balance(profile.wallet);
    const receipt = applySettlement(profile, result, false, true, { chapterCost: next.chapterCost });
    if (typeof receipt === "string") throw new Error(receipt);
    expect(receipt.balanceAfter).toBe(before + receipt.lines.reduce((sum, line) => sum + line.amount, 0));
    profile.career = next.career;
    if (next.eventId) scenes.push(next.eventId);
  }
  expect(scenes).toEqual(["S-A", "S-B", "S-C", "S-D"]);
  expect(profile.career.completedMissionIds.slice(-6)).toEqual(ids);
  expect(profile.career.pendingInvitationId).toBe("invite:Q01");
  expect(arriveChapter(profile.career, "invite:Q01")?.eventId).toBe("Q-A");
});

registerQA02("sochi", {
  S01: () => delivery(0, true, false, "s01-upper"),
  S02: () => delivery(1, true, false, "s02-upper"),
  S03: sprint,
  S04: () => delivery(2, false, false, "s04-main"),
  S05: () => tandem(1),
  S06: () => tandem(2),
});
