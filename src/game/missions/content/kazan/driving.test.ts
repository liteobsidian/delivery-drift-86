import { expect, it } from "vitest";
import { qa02Car, registerQA02 } from "../../qa/release-matrix";
import { BuildingSpatialIndex } from "../../../building-spatial-index";
import { Car } from "../../../car";
import { generateCityBuildingSites } from "../../../city-building-layout";
import { DT, SEASON_STARTER_CAR } from "../../../config";
import type { RoadPath } from "../../../map-layouts";
import { CompetitionDriving, type TandemPassReport } from "../../../race/competition-driving";
import { RaceLine, ScriptedRival } from "../../../race/rivals";
import type { SprintState } from "../../../race/sprint";
import { RoadSpatialIndex } from "../../../road-spatial-index";
import type { Traffic } from "../../../traffic";
import { COAST } from "../../../vehicle/drive-command";
import { World } from "../../../world";
import { GateProgress } from "../../gates";
import { SeasonDriving } from "../../season-driving";
import { SeasonRun } from "../../season-run";
import type { SeasonCard } from "../../season-entry";
import type { PointXZ } from "../../types";
import { Q03_COMPETITION, Q05_COMPETITION, Q06_COMPETITION } from "./competition";
import { KAZAN_DELIVERIES } from "./delivery";
import { KAZAN_LAYOUT, crossingRoad, interchangeStart, interchangeInner, interchangeWide, interchangeFinish, invoices, marketBoulevard,
  marketLane, marketShow, marketStart, marketYard, overpass, railDepot, railStart, showBypass,
  warehouseEntry, warehouseService, warehouseStreet, warehouseYard } from "./layout";
import { RailwayCrossing } from "../../../railway-crossing";

const roads = new RoadSpatialIndex(KAZAN_LAYOUT);
const obstacles = [...generateCityBuildingSites(KAZAN_LAYOUT, roads), ...KAZAN_LAYOUT.landmarks, ...KAZAN_LAYOUT.barriers!];
function makeWorld(): World {
  return Object.assign(Object.create(World.prototype), {
    layout: KAZAN_LAYOUT, perimeter: KAZAN_LAYOUT.bounds, roadIndex: roads, deckSites: [],
    railway: new RailwayCrossing(KAZAN_LAYOUT.railwayCrossing!),
    buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
      const rx = (Math.abs(Math.cos(site.rotation)) * site.width + Math.abs(Math.sin(site.rotation)) * site.depth) / 2;
      const rz = (Math.abs(Math.sin(site.rotation)) * site.width + Math.abs(Math.cos(site.rotation)) * site.depth) / 2;
      return { minX: site.x - rx, maxX: site.x + rx, minZ: site.z - rz, maxZ: site.z + rz, topY: 9, collisionRect: site };
    })),
    puddles: [], cobbles: [], ramps: [], knockStreetLamp: () => null,
  });
}

const traffic = { update: () => 0 } as unknown as Traffic;
const routeLine = (paths: RoadPath[]) => paths.flatMap((path, i) => i ? path.points.slice(1) : path.points);

function driveDelivery(card: SeasonCard, paths: RoadPath[], delay = 0, rejectedCargo?: number, waitAtCrossing = false) {
  const mission = card.mission;
  if (mission.family !== "delivery") throw new Error("Missing delivery");
  const world = makeWorld();
  const car = qa02Car(SEASON_STARTER_CAR);
  const vehicle = () => ({ carId: car.spec.glb, hp: car.hp, maxHp: 100 });
  const gates = new GateProgress(card.route.gates!, card.route.firstGates!);
  const run = new SeasonRun("q-road-test", { ...mission, launch: card.launch, rewardKey: card.rewardKey,
    routeVariant: "main", timeOfDay: "day", vehicle: { carId: car.spec.glb, tune: {} } }, vehicle());
  car.resetPose(card.route.spawn.x, card.route.spawn.z, card.route.spawn.heading);
  if (rejectedCargo !== undefined) car.cargo = rejectedCargo;
  while (run.countdownTicks) run.tickCountdown();
  const line = new RaceLine(routeLine(paths));
  const waypoints = line.points.map((_, index) => {
    if (!index || index === line.points.length - 1) return 11;
    const before = line.at(line.stations[index] - 0.1);
    const after = line.at(line.stations[index] + 0.1);
    const turn = Math.acos(Math.max(-1, Math.min(1, before.dx * after.dx + before.dz * after.dz)));
    return Math.max(6, 14 - 5.5 * turn);
  });
  const showAttempt = paths.includes(marketShow);
  const showAngles = [0, -0.24, -0.31, -0.08, 0, 0, 0];
  const driver = new ScriptedRival(line, { id: "q-delivery-qa", role: "sprint", speed: waypoints,
    offset: waypoints.map(() => 0),
    drift: showAttempt ? line.points.map(point => showAngles[marketShow.points.indexOf(point)] ?? 0) : undefined });
  const driving = new SeasonDriving();
  let length = 0, crossingClosedDuringDrive = false, railsHeight = 0, maxRailImpact = 0, waitingTicks = 0;
  const seen = new Set<string>();
  let stopTarget: PointXZ | undefined;
  try {
    for (let tick = 0; tick < mission.rules.timeLimit * 60 && !run.result; tick++) {
      world.railway!.update(DT);
      const stop = mission.rules.stops[run.state.delivery!.stopIndex];
      stopTarget = stop.bay;
      const current = line.project(car.pos).s;
      const distance = line.project(stop.bay).s - current;
      const readyToStop = stop.requiredGates?.every(id => seen.has(id));
      const metresToStop = Math.sqrt(Math.max(0, 2 * car.spec.brake * 0.37 * (distance - 0.7)));
      const speed = car.vel.length();
      const next = card.route.gates!.find(gate => gates.nextGateIds.includes(gate.id) && line.project(gate.center).s > current - 0.75
        && Math.abs(line.project(gate.center).lateral) < gate.halfWidth + 2);
      const ideal = driver.command(car, car, tick, next ?? card.route.gates!.at(-1), false, 1);
      const throttleLimited = readyToStop && distance < 15 && speed > metresToStop;
      const blocked = waitAtCrossing && world.railway!.status.closed && !seen.has("q02-crossing-exit")
        && car.pos.z >= 12 && car.pos.z < 24 && Math.abs(car.pos.x - world.railway!.definition.x) < 5;
      if (blocked && car.vel.length() < 1) waitingTicks++;
      const step = driving.step(DT, tick < delay || blocked || readyToStop && (distance < 1.8 || throttleLimited)
        ? { ...ideal, throttle: 0, brake: 1 } : ideal, car, world, traffic, () => false, () => {});
      const { res } = step;
      if (Math.abs(car.pos.z - world.railway!.definition.z) < 9) maxRailImpact = Math.max(maxRailImpact, res.impact);
      length += Math.hypot(car.pos.x - step.before.center.x, car.pos.z - step.before.center.z);
      if (Math.abs(car.pos.z - world.railway!.definition.z) < 1) {
        railsHeight = Math.max(railsHeight, car.airY);
        crossingClosedDuringDrive ||= world.railway!.status.closed;
      }
      const gateCrossings = !res.airborne && !car.isFlipping && res.motion
        ? gates.advance(res.motion.from, res.motion.to, { tick, kind: "drive",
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
        violations: res.offRoad ? [{ kind: "off-road", source: "road-boundary" }] : [],
        optionalSectorSupported: !!(mission.rules.optionalSector && world.roadSupportAt(car.pos.x, car.pos.z, car.airY, [mission.rules.optionalSector.edgeId])),
      });
    }
    return { result: run.result, length, seen: [...seen], railsHeight, crossingClosedDuringDrive, maxRailImpact, waitingTicks,
      pose: [car.pos.x, car.pos.z, car.airY], stopTarget };
  } finally { car.dispose(); }
}

it("physically travels the open level crossing and the longer closed-state overpass", () => {
  const direct = driveDelivery(KAZAN_DELIVERIES[1], [railStart, crossingRoad, railDepot]);
  const bypass = driveDelivery(KAZAN_DELIVERIES[1], [railStart, overpass, railDepot], 9 * 60);
  const waited = driveDelivery(KAZAN_DELIVERIES[1], [railStart, crossingRoad, railDepot], 9 * 60, undefined, true);

  expect(direct.result?.status, JSON.stringify({ ...direct, result: direct.result && [direct.result.reason, direct.result.elapsedTicks, direct.result.metrics.cargoIntegrity] })).toBe("completed");
  expect(bypass.result?.status, JSON.stringify({ ...bypass, result: bypass.result && [bypass.result.reason, bypass.result.elapsedTicks, bypass.result.metrics.cargoIntegrity] })).toBe("completed");
  expect(direct.seen).toContain("q02-crossing-exit");
  expect(direct.crossingClosedDuringDrive).toBe(false);
  expect(bypass.seen).toContain("q02-overpass-exit");
  expect(bypass.crossingClosedDuringDrive).toBe(true);
  expect(bypass.railsHeight).toBeGreaterThan(5);
  expect(bypass.length - direct.length).toBeGreaterThan(50);
  expect(bypass.result!.elapsedTicks - direct.result!.elapsedTicks).toBeGreaterThan(10 * 60);
  expect(bypass.result!.lines).toEqual(direct.result!.lines);
  expect(waited.result?.status, JSON.stringify(waited)).toBe("completed");
  expect(waited.waitingTicks).toBeGreaterThan(10 * 60);
  expect(waited.maxRailImpact).toBe(0);
  expect(waited.result!.elapsedTicks).toBeGreaterThan(bypass.result!.elapsedTicks);
});

it("stops a moving 2107 before the closed arm and lets a car already on the rails clear it", () => {
  const world = makeWorld();
  const railway = world.railway!;
  const { x, z, openSeconds } = railway.definition;
  for (let tick = 0; tick < openSeconds * 60; tick++) railway.update(DT);
  const entering = new Car(SEASON_STARTER_CAR);
  const leaving = new Car(SEASON_STARTER_CAR);
  entering.resetPose(x, z - 11, 0);
  leaving.resetPose(x, z - 1, 0);
  let impact = 0;
  let farthest = -Infinity;
  try {
    for (let tick = 0; tick < 140; tick++) {
      railway.update(DT);
      const entry = entering.step(DT, { ...COAST, throttle: 1 }, world);
      leaving.step(DT, { ...COAST, throttle: 1 }, world);
      impact = Math.max(impact, entry.impact);
      farthest = Math.max(farthest, entering.pos.z);
    }
    expect(farthest).toBeLessThan(z - 6.8);
    expect(impact).toBeGreaterThan(3);
    expect(leaving.pos.z).toBeGreaterThan(z + 9);
  } finally { entering.dispose(); leaving.dispose(); }
});

it.each([
  { paths: [marketStart, marketLane, invoices, marketShow, marketYard], branch: "q01-market-row" },
  { paths: [marketStart, marketBoulevard, invoices, marketShow, marketYard], branch: "q01-wide-street" },
])("joins $branch into the same market show and signs both deliveries", ({ paths, branch }) => {
  const drive = driveDelivery(KAZAN_DELIVERIES[0], paths);

  expect(drive.result?.status, JSON.stringify(drive)).toBe("completed");
  expect(drive.seen).toEqual([branch, "q01-first-invoice", "q01-show-entry", "q01-show-exit", "q01-yard"]);
  expect(drive.result?.lines.find(line => line.kind === "show-tip")?.amount, JSON.stringify(drive.result?.metrics.showPasses)).toBeGreaterThan(0);
  expect(drive.result?.metrics.completedStops).toEqual(["q-market-invoice-one", "q-market-invoice-two"]);
});

it("refuses a physically delivered but damaged market order", () => {
  const drive = driveDelivery(KAZAN_DELIVERIES[0], [marketStart, marketLane, invoices, showBypass, marketYard], 0, 84);
  expect(drive.result?.reason).toBe("cargo-integrity");
  expect(drive.seen).toContain("q01-first-invoice");
  expect(drive.result?.lines).toEqual([]);
});

it("physically earns the warehouse sector and completes the ordinary branch without it", () => {
  const sector = driveDelivery(KAZAN_DELIVERIES[2], [warehouseEntry, warehouseService, warehouseYard]);
  const ordinary = driveDelivery(KAZAN_DELIVERIES[2], [warehouseEntry, warehouseStreet, warehouseYard]);

  expect(sector.result?.status, JSON.stringify(sector)).toBe("completed");
  expect(sector.result?.optionalSector?.id, JSON.stringify(sector)).toBe("q-warehouse-22");
  expect(ordinary.result?.status, JSON.stringify(ordinary)).toBe("completed");
  expect(ordinary.result?.optionalSector).toBeUndefined();
});

const sprintRoutes = [
  { scenario: Q03_COMPETITION, branch: "q03-inner", playerLine: new RaceLine([...routeLine([interchangeStart, interchangeInner]), ...interchangeFinish.points.slice(2)]) },
  { scenario: Q03_COMPETITION, branch: "q03-wide", playerLine: new RaceLine(routeLine([interchangeStart, interchangeWide, interchangeFinish])) },
  { scenario: Q06_COMPETITION, branch: "q06-merge", playerLine: new RaceLine(Q06_COMPETITION.line) },
];

function sprint({ scenario, branch, playerLine }: typeof sprintRoutes[number]) {
  if (scenario.family !== "sprint") throw new Error("Missing sprint");
  const car = qa02Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const driver = new ScriptedRival(playerLine, {
    ...scenario.sprint, speed: playerLine.points.map((_, i) => playerLine.points.length === scenario.line.length
      ? scenario.sprint.speed[i] + (i >= 7 ? 2 : 3.2) : i < 3 ? 15 : i > 10 ? 16 : 14),
    offset: playerLine.points.map((_, index) => index < 2 ? -4 : branch === "q03-inner" && index >= 5 ? -2.6 : index > 8 ? -2.4 : -1.6), overtakes: [],
  });
  try {
    let frame;
    for (let tick = 0; tick < scenario.referenceTime * 2 * 60 && !frame?.judge; tick++) {
      const observedRival = branch === "q03-inner" ? car : race.rival;
      frame = race.step(DT, driver.command(car, observedRival, tick, race.nextGate, false, 1), raceWorld, false);
    }
    const scores = frame?.judge?.metrics.sprint as SprintState;
    expect(scores?.player.finish?.crossing.gateId, JSON.stringify({ player: scores?.player, pose: car.pos.toArray(), hp: car.hp })).toBe(scenario.gates.at(-1)?.id);
    expect(scores?.rival.finish?.crossing.gateId, JSON.stringify(scores?.rival)).toBe(scenario.gates.at(-1)?.id);
    expect(scores.player.splits.map(split => split.gateId)).toContain(branch);

    if (branch === "q06-merge") {
      expect(playerLine.stations.at(-1)).toBeGreaterThan(420);
      expect(scores.player.adjusted).toBeGreaterThan(29);
      expect(scores.player.splits).toHaveLength(5);
    }
    expect(frame?.judge?.status, JSON.stringify({ player: scores.player.adjusted, rival: scores.rival.adjusted })).toBe("won");
    expect(frame?.judge?.metrics.recordElapsedTicks).toBeCloseTo(scores.player.adjusted! * 60, 8);
    return frame?.judge;
  } finally { car.dispose(); race.rival.dispose(); }
}

it.each(sprintRoutes)("wins against a physically moving rival via $branch", route => { sprint(route); });

const raceWorld = makeWorld();

function tandem() {
  const scenario = Q05_COMPETITION;
  if (scenario.family !== "tandem") throw new Error("Missing tandem");
  const car = qa02Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const playerScript = (chasing: boolean) => {
    const script = chasing ? scenario.chase : scenario.lead;
    const medium = car.spec.glb !== SEASON_STARTER_CAR.glb;
    return { ...script, role: medium && chasing ? "sprint" as const : script.role,
      speed: script.speed.map(speed => speed + (chasing ? medium ? 0.8 : 1 : 0.2)),
      drift: script.drift?.map((angle, index) => {
        if (medium && chasing && index >= 8 && index < 14) return index === 8 ? 0.12 : 0.31;
        return index > 10 && index < 14 ? 0.31 : angle;
      }),
      offset: script.offset.map((offset, index) => index > 9 ? offset * 0.47 : offset) };
  };
  let driver = new ScriptedRival(race.line, playerScript(false));
  let frame;
  try {
    for (let tick = 0; tick < 130 * 60 && !frame?.judge; tick++) {
      frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, 1), raceWorld, false);
      if (frame.restartCountdown) {
        driver = new ScriptedRival(race.line, playerScript(race.hudText.includes("Преследующий")));
        for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, raceWorld, true);
      }
    }
    expect(frame?.judge?.status, JSON.stringify((frame?.judge?.metrics.tandem as TandemPassReport[][] | undefined)?.map(
      pair => pair.map(pass => [pass.player.score, pass.rival.score, pass.player.faults, pass.rival.faults])))).toBe("won");
    const pairs = frame?.judge?.metrics.tandem as TandemPassReport[][] | undefined;
    expect(pairs?.[0], JSON.stringify(pairs)).toMatchObject([
      { player: { role: "lead", completed: true, perZone: [{ requiredDrift: true }, { requiredDrift: true }] },
        rival: { role: "chase", completed: true } },
      { player: { role: "chase", completed: true, perZone: [{ requiredDrift: true }, { requiredDrift: true }] },
        rival: { role: "lead", completed: true } },
    ]);
  } finally { car.dispose(); race.rival.dispose(); }
}
it("runs both Q05 roles in the same car and scores two separate arcs", tandem);

registerQA02("kazan", {
  Q01: () => driveDelivery(KAZAN_DELIVERIES[0], [marketStart, marketLane, invoices, showBypass, marketYard]),
  Q02: () => driveDelivery(KAZAN_DELIVERIES[1], [railStart, overpass, railDepot], 9 * 60),
  Q03: () => sprint(sprintRoutes[1]),
  Q04: () => driveDelivery(KAZAN_DELIVERIES[2], [warehouseEntry, warehouseStreet, warehouseYard]),
  Q05: tandem,
  Q06: () => sprint(sprintRoutes[2]),
});
