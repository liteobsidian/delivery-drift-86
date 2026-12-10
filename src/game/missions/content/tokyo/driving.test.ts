import { expect, it } from "vitest";
import { qa02Car, registerQA02 } from "../../qa/release-matrix";
import { BuildingSpatialIndex } from "../../../building-spatial-index";
import type { Car } from "../../../car";
import { generateCityBuildingSites } from "../../../city-building-layout";
import { DT, SEASON_STARTER_CAR, STARTER_CAR } from "../../../config";
import type { RoadPath } from "../../../map-layouts";
import { balance, newProfile } from "../../../profile/model";
import { applySettlement } from "../../../profile/settlement";
import { CompetitionDriving, type TandemPassReport } from "../../../race/competition-driving";
import { RaceLine, ScriptedRival } from "../../../race/rivals";
import type { SprintState } from "../../../race/sprint";
import { RailwayCrossing } from "../../../railway-crossing";
import { RoadSpatialIndex } from "../../../road-spatial-index";
import type { Traffic } from "../../../traffic";
import { COAST } from "../../../vehicle/drive-command";
import { World } from "../../../world";
import { advanceCampaign, completeCredits } from "../../campaign";
import { GateProgress } from "../../gates";
import { SeasonDriving } from "../../season-driving";
import { SeasonRun } from "../../season-run";
import { settleAttempt } from "../../settle";
import { STORY_MISSIONS } from "../manifest";
import { compileRunPlan } from "../registry";
import { validateContent } from "../validate";
import { T03_COMPETITION, T05_COMPETITION, T06_COMPETITION, TOKYO_COMPETITIONS } from "./competition";
import { TOKYO_DELIVERIES } from "./delivery";
import { helmetBay, helmetHigh, helmetLow, helmetStart, lightAvenue, lightOrigin, lightPocket, lightService, odaibaOrigin,
  ringFinish, ringGrid, ringInner, ringOuter, shopApproach, shopBypass, shoppingAvenue, shoppingLanes, shopPocket, shopShow,
  TOKYO_LAYOUT } from "./layout";
import { TOKYO_PACKAGE } from "./package";

const roadIndex = new RoadSpatialIndex(TOKYO_LAYOUT);
const obstacles = [...generateCityBuildingSites(TOKYO_LAYOUT, roadIndex), ...TOKYO_LAYOUT.landmarks, ...TOKYO_LAYOUT.barriers!];
const world: World = Object.assign(Object.create(World.prototype), {
  layout: TOKYO_LAYOUT, perimeter: TOKYO_LAYOUT.bounds, roadIndex, deckSites: [],
  railway: new RailwayCrossing(TOKYO_LAYOUT.railwayCrossing!),
  buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
    const rx = (Math.abs(Math.cos(site.rotation)) * site.width + Math.abs(Math.sin(site.rotation)) * site.depth) / 2;
    const rz = (Math.abs(Math.sin(site.rotation)) * site.width + Math.abs(Math.cos(site.rotation)) * site.depth) / 2;
    return { minX: site.x - rx, maxX: site.x + rx, minZ: site.z - rz, maxZ: site.z + rz, topY: 9, collisionRect: site };
  })),
  puddles: [], cobbles: [], ramps: [], knockStreetLamp: () => null,
});
const traffic = { update: () => 0 } as unknown as Traffic;
const routeLine = (paths: RoadPath[]) => paths.flatMap((path, i) => i ? path.points.slice(1) : path.points);

it("publishes the six story routes and all ten post-credit cards with valid gates", () => {
  expect(validateContent([TOKYO_PACKAGE])).toEqual([]);
  expect(TOKYO_PACKAGE.layout.trafficSide).toBe("left");
  expect(TOKYO_PACKAGE.storyCards).toHaveLength(6);
  expect(TOKYO_PACKAGE.freeCards).toHaveLength(8);
  expect(TOKYO_PACKAGE.rematchCards).toHaveLength(2);
});

function delivery(cardIndex: number, paths: RoadPath[], reverse = false, missedGear = false, cargo = 100) {
  const card = TOKYO_DELIVERIES[cardIndex];
  const mission = card.mission;
  if (mission.family !== "delivery") throw new Error("Missing delivery");
  const car = qa02Car(SEASON_STARTER_CAR);
  const vehicle = () => ({ carId: car.spec.glb, hp: car.hp, maxHp: 100 });
  const gates = new GateProgress(card.route.gates!, card.route.firstGates!);
  const run = new SeasonRun("t-delivery-test", compileRunPlan(card, { carId: car.spec.glb, tune: {} }), vehicle());
  car.resetPose(card.route.spawn.x, card.route.spawn.z, card.route.spawn.heading);
  car.cargo = cargo;
  while (run.countdownTicks) run.tickCountdown();
  const line = new RaceLine(routeLine(paths));
  const speeds = line.points.map((_, index) => {
    if (!index || index === line.points.length - 1) return 11;
    const previous = line.at(line.stations[index] - 0.1);
    const next = line.at(line.stations[index] + 0.1);
    const turn = Math.acos(Math.max(-1, Math.min(1, previous.dx * next.dx + previous.dz * next.dz)));
    return Math.max(6, 14 - 5.5 * turn);
  });
  const showAttempt = paths.includes(shopShow);
  const showAngles = [0, -0.24, -0.31, -0.08, 0, 0, 0];
  const driver = new ScriptedRival(line, { id: "tokyo-delivery-qa", role: "sprint", speed: speeds,
    offset: speeds.map(() => 0), drift: showAttempt ? line.points.map(point => showAngles[shopShow.points.indexOf(point)] ?? 0) : undefined });
  const driving = new SeasonDriving();
  let length = 0, maxY = 0, reverseTicks = 0;
  const seen = new Set<string>();
  try {
    for (let tick = 0; tick < mission.rules.timeLimit * 60 && !run.result; tick++) {
      const stopIndex = run.state.delivery!.stopIndex;
      const stop = mission.rules.stops[stopIndex];
      const current = line.project(car.pos).s;
      const backing = reverse && seen.has("t04-pull-forward");
      const distance = backing ? car.pos.z - stop.bay.z : line.project(stop.bay).s - current;
      const readyToStop = stop.requiredGates?.every(id => seen.has(id));
      const speedToStop = Math.sqrt(Math.max(0, 2 * car.spec.brake * 0.37 * (distance - 0.7)));
      const speed = car.vel.length();
      const next = card.route.gates!.find(gate => gates.nextGateIds.includes(gate.id) && line.project(gate.center).s > current - 0.75
        && Math.abs(line.project(gate.center).lateral) < gate.halfWidth + 2);
      const aim = Math.atan2(stop.bay.x - car.pos.x, stop.bay.z - car.pos.z) - car.heading;
      const steer = -Math.max(-1, Math.min(1, Math.atan2(Math.sin(aim), Math.cos(aim)) * 2.35));
      const ideal = readyToStop && distance < 19
        ? { ...COAST, steer, throttle: speed < Math.min(7, distance) ? 0.6 : 0 }
        : driver.command(car, car, tick, next ?? card.route.gates!.at(-1), false, 1);
      const braking = readyToStop && (distance < 1.8 || distance < 15 && speed > speedToStop);
      const command = braking ? { ...ideal, throttle: 0, brake: 1 }
        : backing ? { ...COAST, reverse: speed < 4 || car.speed > 0 ? 0.8 : 0 } : ideal;
      const step = driving.step(DT, command, car, world, traffic, () => false, () => {});
      const { res } = step;
      length += Math.hypot(car.pos.x - step.before.center.x, car.pos.z - step.before.center.z);
      maxY = Math.max(maxY, car.airY);
      if (car.speed < -0.5) reverseTicks++;
      const gateCrossings = !res.airborne && !car.isFlipping && res.motion
        ? gates.advance(res.motion.from, res.motion.to, { tick, kind: "drive",
          gear: car.speed < -0.5 && !missedGear ? "reverse" : "forward",
          supportAt: (position, edges) => world.roadSupportAt(position.x, position.z, position.y, edges) }) : [];
      const ids = gateCrossings.map(crossing => crossing.gateId);
      for (const id of ids) seen.add(id);
      const support = world.roadSupportAt(car.pos.x, car.pos.z, car.airY, stop.bay.edgeId ? [stop.bay.edgeId] : undefined);
      const slipAngle = Math.atan2(res.drift, Math.max(0.001, Math.abs(car.speed))) * 180 / Math.PI;
      run.step({ vehicle: vehicle(), cargo: Object.fromEntries(mission.rules.items.map(item => [item.id, car.cargo / 100])),
        position: { x: car.pos.x, z: car.pos.z, layerId: support?.layerId ?? null, edgeId: support?.edgeId },
        speed: car.vel.length(), gates: ids, gateCrossings,
        show: { x: car.pos.x, z: car.pos.z, slipAngle, supported: !res.airborne && !res.offRoad, gates: ids,
          controlled: !res.airborne && !res.offRoad && car.speed > 5 && slipAngle >= 10 && slipAngle <= 55 && res.impact === 0 },
        violations: res.offRoad && !run.state.violations.length ? [{ kind: "off-road", source: "road-boundary" }] : [],
      });
    }
    return { result: run.result, length, seen: [...seen], maxY, reverseTicks, pose: car.pos.toArray() };
  } finally { car.dispose(); }
}

it.each([
  { branch: shoppingLanes, id: "t01-side-streets" },
  { branch: shoppingAvenue, id: "t01-main-street" },
])("reaches the Odaiba show through $id and accepts the delivery", ({ branch, id }) => {
  const direct = delivery(0, [odaibaOrigin, branch, shopApproach, shopBypass, shopPocket]);
  const shown = delivery(0, [odaibaOrigin, branch, shopApproach, shopShow, shopPocket]);
  expect(direct.result?.status, JSON.stringify(direct)).toBe("completed");
  expect(shown.result?.status, JSON.stringify(shown)).toBe("completed");
  expect(shown.seen).toContain(id);
  expect(shown.result!.lines.some(line => line.kind === "show-tip")).toBe(true);
  expect(direct.result!.lines.some(line => line.kind === "show-tip")).toBe(false);
  expect(shown.length).toBeGreaterThan(direct.length + 15);

});

it("takes the high viaduct and the low collector to the same equipment bay", () => {
  const high = delivery(1, [helmetStart, helmetHigh, helmetBay]);
  const low = delivery(1, [helmetStart, helmetLow, helmetBay]);
  expect(high.result?.status, JSON.stringify(high)).toBe("completed");
  expect(low.result?.status, JSON.stringify(low)).toBe("completed");
  expect(high.seen).toContain("t02-upper-narrow");
  expect(low.seen).toContain("t02-collector");
  expect(high.maxY).toBeGreaterThan(5);
  expect(low.maxY).toBeLessThan(0.4);
  expect(low.length - high.length).toBeGreaterThan(70);

  const damaged = delivery(1, [helmetStart, helmetLow, helmetBay], false, false, 95);
  expect(damaged.result?.reason).toBe("cargo-integrity");
  expect(damaged.result?.lines).toEqual([]);
});

it("checks both light units and accepts a real backing maneuver under the bridge or a forward pull-in", () => {
  const pocket = delivery(2, [lightOrigin, lightService], true);
  const avenue = delivery(2, [lightOrigin, lightAvenue, lightPocket]);
  expect(pocket.result?.status, JSON.stringify(pocket)).toBe("completed");
  expect(avenue.result?.status, JSON.stringify(avenue)).toBe("completed");
  expect(pocket.seen).toContain("t04-reverse-pocket");
  expect(pocket.reverseTicks).toBeGreaterThan(100);
  expect(avenue.seen).toContain("t04-open-pull-in");
  expect(avenue.reverseTicks).toBe(0);
  expect(pocket.result?.metrics.completedStops).toEqual(["t-light-first-check", "t-light-handoff"]);
  expect(avenue.result?.metrics.completedStops).toEqual(pocket.result?.metrics.completedStops);

  const wrongGear = delivery(2, [lightOrigin, lightService], true, true);
  expect(wrongGear.seen).not.toContain("t04-reverse-pocket");
  expect(wrongGear.result?.reason).toBe("timeout");
});

function sprint(inner = false, inviteOvertake = false) {
  const scenario = T03_COMPETITION;
  if (scenario.family !== "sprint") throw new Error("Missing sprint");
  const car = qa02Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const playerLine = new RaceLine(routeLine([ringGrid, inner ? ringInner : ringOuter, ringFinish]));
  const driver = new ScriptedRival(playerLine, {
    ...scenario.sprint, speed: playerLine.points.map((_, i) => inviteOvertake && i >= 14 ? 7
      : inner ? i < 4 ? 16 : i > 8 ? 17 : 14 : scenario.sprint.speed[i] + 2.4),
    offset: playerLine.points.map((_, i) => i < 2 ? 4 : inviteOvertake ? 0 : inner ? 3.6 : 2.6), overtakes: [],
  });
  let overtakingDecision = false;
  let ledOnStraight = false;
  let overtook = false;
  try {
    let frame;
    for (let tick = 0; tick < scenario.referenceTime * 2 * 60 && !frame?.judge; tick++) {
      frame = race.step(DT, driver.command(car, inner ? car : race.rival, tick, race.nextGate, false, 1), world, false);
      overtakingDecision ||= race.rivalDecision.kind === "pass";
      const onStraight = (car: Car) => car.pos.x < 177 && car.pos.x > 98 && Math.abs(car.pos.z - 24) < 8;
      if (onStraight(car) && onStraight(race.rival)) {
        const gap = race.rival.pos.x - car.pos.x;
        ledOnStraight ||= gap > 4;
        overtook ||= ledOnStraight && gap < -4;
      }
    }
    const scores = frame?.judge?.metrics.sprint as SprintState;
    expect(scores?.player.finish?.crossing.gateId, JSON.stringify({ player: scores?.player, pose: car.pos.toArray() })).toBe("t03-finish");
    expect(scores?.rival.finish?.crossing.gateId, JSON.stringify(scores?.rival)).toBe("t03-finish");
    expect(scores.player.splits.map(split => split.gateId)).toContain(inner ? "t03-inner" : "t03-outer");

    return { frame, scores, overtook: overtakingDecision && overtook };
  } finally { car.dispose(); race.rival.dispose(); }
}

it("runs both T03 routes against Kirill and physically overtakes in the common corridor", () => {
  expect(sprint(true).frame?.judge?.status).toBe("won");
  expect(sprint(false).frame?.judge?.status).toBe("won");
  const report = sprint(false, true);
  expect(report.overtook).toBe(true);
  expect(report.frame?.judge?.status).toBe("lost");
  expect(report.scores.rival.adjusted).toBeLessThan(report.scores.player.adjusted!);
});

function tandem(final: boolean, mode: "win" | "omit-arc" | "tie" | "left-line" = "win") {
  const scenario = final ? T06_COMPETITION : T05_COMPETITION;
  if (scenario.family !== "tandem") throw new Error("Missing tandem");
  const car = qa02Car(mode === "tie" ? STARTER_CAR : SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const script = () => {
    const chasing = race.hudText.includes("Преследующий");
    const rival = chasing ? scenario.chase : scenario.lead;
    if (mode === "tie") {
      // The chase judge is more forgiving for the player, so identical inputs would win.
      return chasing ? { ...rival, drift: rival.drift?.map(angle => angle * 0.395) } : rival;
    }
    const mediumFinal = final && car.spec.glb !== SEASON_STARTER_CAR.glb;
    return {
      ...rival, speed: rival.speed.map(speed => speed + (chasing ? 1 : 0.2)),
      offset: rival.offset.map((offset, index) => mode === "left-line" && !chasing && index < 3 ? -5.3 : index > 9 ? offset * 0.47 : offset),
      drift: rival.drift?.map((angle, index) => {
        if (mode === "omit-arc" && index > 8) return 0;
        if (mediumFinal && !chasing && index < 8) return angle * 1.08;
        return index > 10 && index < 14 ? 0.31 : angle;
      }),
    };
  };
  let driver = new ScriptedRival(race.line, script());
  let restarts = 0;
  const entryLines: string[] = [];
  try {
    let frame;
    for (let tick = 0; tick < 240 * 60 && !frame?.judge; tick++) {
      const previousZ = car.pos.z;
      const command = driver.command(car, race.rival, tick, race.nextGate, false, 1);
      const mediumChaser = final && car.spec.glb !== SEASON_STARTER_CAR.glb && mode !== "tie"
        && race.hudText.includes("Преследующий");
      if (mediumChaser) {
        const gap = race.line.project(race.rival.pos).s - race.line.project(car.pos).s;
        const aimGap = car.trafficFootprint.halfLength * 3.5 + race.rival.trafficFootprint.halfLength;
        const target = Math.max(0, Math.min(21, race.rival.vel.length() + (gap - aimGap) * 0.9));
        const error = target - car.vel.length();
        command.throttle = Math.max(0, Math.min(1, 0.3 + error * 0.37));
        command.brake = Math.max(0, Math.min(1, (-error - 0.4) * 0.35));
      }
      frame = race.step(DT, command, world, false);
      if (final && previousZ > -68.77 && car.pos.z <= -68.77) {
        entryLines.push(car.pos.x > -10 ? "left" : "right");
      }
      if (frame.restartCountdown) {
        restarts++;
        driver = new ScriptedRival(race.line, script());
        for (let hold = 0; hold < 180; hold++) race.step(DT, COAST, world, true);
      }
    }
    const report = frame?.judge?.metrics.tandem as TandemPassReport[][] | undefined;
    if (!frame?.judge || !report) throw new Error(`Tandem did not settle: ${race.hudText}`);
    const summary = report.map(pair => pair.map(pass => [pass.player.score, pass.rival.score, pass.player.faults, pass.rival.faults,
      pass.player.perZone.map(zone => zone.requiredDrift), pass.rival.perZone.map(zone => zone.requiredDrift)]));
    return { judge: frame.judge, report, restarts, summary, entryLines, length: race.line.stations.at(-1) };
  } finally { car.dispose(); race.rival.dispose(); }
}

it("wins T05 and final T06 with two physical roles and both judged arcs", () => {
  for (const final of [false, true]) {
    const result = tandem(final);
    expect(result.judge.status, JSON.stringify(result.summary)).toBe("won");

    expect(result.report[0].map(pass => [pass.player.role, pass.player.completed, pass.rival.completed]))
      .toEqual([["lead", true, true], ["chase", true, true]]);
    expect(result.report[0].map(pass => pass.player.perZone.map(zone => zone.requiredDrift))).toEqual([[true, true], [true, true]]);
  }
});

it("opens the epilogue for a verified T06 win and keeps the final prize one-time", () => {
  const result = tandem(true);
  const profile = newProfile("tokyo-final");
  profile.career = { invitationId: "T01", completedMissionIds: STORY_MISSIONS.slice(0, -1).map(mission => mission.id) };
  const id = profile.garage.selectedCarId;
  const plan = compileRunPlan(TOKYO_COMPETITIONS[2], { carId: id, tune: {} });
  const record = (judged = result.judge) => settleAttempt(plan, { ...judged, attemptId: "t06-final",
    elapsedTicks: judged.eventTick, violations: [], vehicle: { carId: id, hp: 100, maxHp: 100 } });
  const loss = tandem(true, "omit-arc");
  expect(loss.judge.status, JSON.stringify(loss.summary)).toBe("lost");
  expect(advanceCampaign(profile.career, record(loss.judge))).toBeUndefined();
  const winning = record();
  const delta = advanceCampaign(profile.career, winning);
  expect(delta?.eventId).toBe("T-D");
  const before = balance(profile.wallet);
  applySettlement(profile, winning, false, true, { chapterCost: delta?.chapterCost });
  expect(balance(profile.wallet) - before).toBe(41000);
  profile.career = delta!.career;
  expect(advanceCampaign(profile.career, winning)).toBeUndefined();
  applySettlement(profile, winning, true, true);
  expect(balance(profile.wallet) - before).toBe(41000);
  const credits = completeCredits(profile.career);
  expect(credits?.eventId).toBe("credits-completed");
  expect(completeCredits(credits!.career)).toBeUndefined();
});

it("drives the other T06 entrance through both physical roles", () => {
  const alternate = tandem(true, "left-line");
  expect(alternate.entryLines.slice(0, 2)).toEqual(["left", "right"]);
  expect(alternate.report[0].map(pass => [pass.player.completed, pass.rival.completed]))
    .toEqual([[true, true], [true, true]]);
  expect(alternate.report[0].every(pass => pass.player.perZone.every(zone => zone.requiredDrift))).toBe(true);
});

it("runs the physically mirrored T06 additional pair after a tie", () => {
  const result = tandem(true, "tie");
  expect(result.judge.status, JSON.stringify(result.summary)).toBe("tied");
  expect(result.report).toHaveLength(2);
  expect(result.restarts).toBe(3);
  expect(result.report.every(pair => pair.every(pass => pass.player.completed && pass.rival.completed))).toBe(true);
});

registerQA02("tokyo", {
  T01: () => delivery(0, [odaibaOrigin, shoppingAvenue, shopApproach, shopBypass, shopPocket]),
  T02: () => delivery(1, [helmetStart, helmetLow, helmetBay]),
  T03: () => sprint(true),
  T04: () => delivery(2, [lightOrigin, lightAvenue, lightPocket]),
  T05: () => tandem(false),
  T06: () => tandem(true),
});
