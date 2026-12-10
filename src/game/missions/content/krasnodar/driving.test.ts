import { expect, it } from "vitest";
import type { Car } from "../../../car";
import { DT, ROAD_W, SEASON_STARTER_CAR } from "../../../config";
import { BuildingSpatialIndex } from "../../../building-spatial-index";
import { generateCityBuildingSites } from "../../../city-building-layout";
import { RoadSpatialIndex } from "../../../road-spatial-index";
import { Traffic } from "../../../traffic";
import { COAST } from "../../../vehicle/drive-command";
import { World } from "../../../world";
import { CompetitionDriving } from "../../../race/competition-driving";
import type { SprintState } from "../../../race/sprint";
import { applyGarageCommand, buyCar, quotePurchase, selectCar } from "../../../garage/commands";
import { LEGACY_KEYS, inspectLegacy, migrateLegacy } from "../../../profile/migrations";
import { balance, newProfile, type BodyState } from "../../../profile/model";
import { applySettlement } from "../../../profile/settlement";
import { applyStoryCommand } from "../../../story/commands";
import { resolveScene } from "../../../story/resolve";
import { advanceCampaign, arriveChapter, getMissionAccess } from "../../campaign";
import { compileRunPlan } from "../registry";
import { qa02Car, registerQA02 } from "../../qa/release-matrix";
import { GateProgress } from "../../gates";
import { SeasonDriving } from "../../season-driving";
import type { SeasonCard } from "../../season-entry";
import { SeasonRun } from "../../season-run";
import type { RaceResult, Violation } from "../../types";
import { KRASNODAR_LAYOUT } from "./layout";
import { createDeliveryPilot, createCompetitionPilot, type DeliveryMode } from "./acceptance-pilot";
import { KRASNODAR_PACKAGE } from "./package";

const roadIndex = new RoadSpatialIndex(KRASNODAR_LAYOUT);
const obstacles = [...generateCityBuildingSites(KRASNODAR_LAYOUT, roadIndex), ...KRASNODAR_LAYOUT.landmarks];
// Use the same road, support, collision and traffic code without constructing the renderer.
const world: World = Object.assign(Object.create(World.prototype), {
  layout: KRASNODAR_LAYOUT, perimeter: KRASNODAR_LAYOUT.bounds, roadIndex, deckSites: [],
  buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
    const rx = (Math.abs(Math.cos(site.rotation)) * site.width + Math.abs(Math.sin(site.rotation)) * site.depth) / 2;
    const rz = (Math.abs(Math.sin(site.rotation)) * site.width + Math.abs(Math.cos(site.rotation)) * site.depth) / 2;
    return { minX: site.x - rx, maxX: site.x + rx, minZ: site.z - rz, maxZ: site.z + rz, topY: 9,
      collisionRect: { x: site.x, z: site.z, width: site.width, depth: site.depth, rotation: site.rotation } };
  })),
  lights: [], puddles: [], cobbles: [{ x: -118, z: 1, w: 17, h: 8 }], ramps: [], knockStreetLamp: () => null,
});
const body = (car: Car) => ({ carId: car.spec.id, maxHp: 100, hp: car.hp });
function delivery(card: SeasonCard, run: SeasonRun, car: Car, mode: DeliveryMode) {
  const { route } = card;
  const { plan } = run.state;
  if (plan.family !== "delivery") throw new Error("Expected delivery");
  car.resetPose(route.spawn.x, route.spawn.z, route.spawn.heading);
  const traffic = new Traffic(world, car.pos);
  traffic.resetForPlayer(car.pos, route.trafficSeed);
  const gates = new GateProgress(route.gates!, route.firstGates!);
  const driving = new SeasonDriving();
  const id = plan.missionId;
  const pilot = createDeliveryPilot(card, mode);
  let result: RaceResult | undefined;
  const crossed: string[] = [];
  let finePaid = false;
  const stopLineZ = -40 - ROAD_W / 2 - 1.6;
  const trace: unknown[] = [];
  for (let tick = 0; tick < plan.rules.timeLimit * 60 && !result; tick++) {
    const previousStop = run.state.delivery?.stopIndex ?? 0;
    const stop = plan.rules.stops[previousStop];
    const command = pilot(car, previousStop);
    const { before, afterMovement, res, wrongWay, trafficHit, flooded } = driving.step(DT, command, car, world, traffic, () => true, () => {}, route.wrongWayCorridor);
    const supported = !res.airborne && !car.isFlipping;
    const moved = car.pos.x !== afterMovement.center.x || car.pos.z !== afterMovement.center.z;
    const passed = supported && !moved && res.motion
      ? gates.advance(res.motion.from, res.motion.to, { tick: tick + 1, kind: "drive",
        supportAt: (pos, edges) => world.roadSupportAt(pos.x, pos.z, pos.y, edges) }).map(gate => gate.gateId) : [];
    crossed.push(...passed);
    const violations: Violation[] = [];
    if (trafficHit > 0 && !run.state.violations.some(event => event.kind === "traffic-contact")) violations.push({ kind: "traffic-contact", source: "civilian" });
    if (wrongWay && !run.state.violations.some(event => event.kind === "wrong-way")) violations.push({ kind: "wrong-way", source: wrongWay });
    if (res.offRoad && !run.state.violations.some(event => event.kind === "off-road")) violations.push({ kind: "off-road", source: "road-boundary" });
    if (mode === "fine" && !finePaid && before.center.z < stopLineZ && car.pos.z >= stopLineZ
      && Math.abs(car.pos.x + 11) < ROAD_W / 2 - 1) {
      // The display owns the light's phase. Model a red interval at this crossing in the headless replay.
      violations.push({ kind: "red-light", source: "signal:-11,-40:0", fine: 800 });
      finePaid = true;
    }
    const support = supported ? world.roadSupportAt(car.pos.x, car.pos.z, car.airY, stop.bay.edgeId ? [stop.bay.edgeId] : undefined) : null;
    const slipAngle = Math.atan2(res.drift, Math.max(0.001, Math.abs(car.speed))) * 180 / Math.PI;
    result = run.step({ vehicle: body(car), position: { x: car.pos.x, z: car.pos.z, layerId: support?.layerId ?? null, edgeId: support?.edgeId },
      speed: car.vel.length(), cargo: Object.fromEntries(plan.rules.items.map(item => [item.id, car.cargo / 100])), flooded,
      gates: passed, violations, show: { x: car.pos.x, z: car.pos.z, slipAngle, supported, gates: passed,
        controlled: supported && car.speed > 5 && slipAngle >= 10 && slipAngle <= 55 && trafficHit <= 0 && res.impact === 0 } });
    if (tick % 120 === 0) trace.push([tick / 60, +car.pos.x.toFixed(1), +car.pos.z.toFixed(1), +car.speed.toFixed(1)]);
  }
  traffic.dispose();
  expect(result?.status, JSON.stringify({ id, reason: result?.reason, metrics: result?.metrics, violations: result?.violations.map(v => v.kind).filter((v, i, a) => a.indexOf(v) === i), crossed, trace })).toBe("completed");
  expect(result!.elapsedTicks).toBeGreaterThan(600);
  return { result: result!, crossed };
}

function competition(card: SeasonCard, run: SeasonRun, car: Car) {
  const scenario = card.route.competition!;
  const race = new CompetitionDriving(scenario, car);
  let result: RaceResult | undefined;
  const createPilot = () => createCompetitionPilot(card, race.hudText.includes("Преследующий"), car.spec.id === "silvia");
  let pilot = createPilot();
  let restart = true;
  let maxElevation = 0;
  try {
    for (let tick = 0; tick < 8 * 60 * 60 && !result; tick++) {
      if (restart) {
        for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, world, true);
        pilot = createPilot();
      }
      const frame = race.step(DT, pilot.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
      restart = !!frame.restartCountdown;
      maxElevation = Math.max(maxElevation, car.airY);
      result = run.step({ vehicle: { ...body(car), ...race.body }, position: { x: car.pos.x, z: car.pos.z, layerId: 0 },
        speed: car.speed, judge: frame.judge, deferCompetitionFailure: true });
    }
    expect(result?.status, JSON.stringify({ reason: result?.reason, sprint: result?.metrics.sprint, maxElevation, position: car.pos })).toBe("won");
    if (result?.missionId === "K06") {
      const sprint = result.metrics.sprint as SprintState;
      expect(maxElevation).toBeGreaterThan(2);
      expect(sprint.player.finish?.crossing.gateId).toBe("k06-finish");
      expect(sprint.rival.finish?.crossing.gateId).toBe("k06-finish");
      if (car.spec.glb === SEASON_STARTER_CAR.glb) {
        expect(sprint.player.raw!).toBeGreaterThan(30);
        expect(sprint.player.raw!).toBeLessThan(45);
        expect(sprint.rival.raw! - sprint.player.raw!).toBeLessThan(4);
      }
    }
    return result!;
  } finally {
    race.rival.dispose();
  }
}

function runCard(card: SeasonCard, mode: DeliveryMode, persistedBody?: BodyState) {
  const car = qa02Car(SEASON_STARTER_CAR);
  if (persistedBody) car.restoreBody(persistedBody);
  const plan = compileRunPlan(card, { carId: car.spec.id, tune: {} });
  const run = new SeasonRun(card.mission.missionId, plan, body(car));
  for (let i = 0; i < 180; i++) run.tickCountdown();
  try {
    return plan.family === "delivery" ? delivery(card, run, car, mode)
      : { result: competition(card, run, car), crossed: [] };
  } finally {
    car.dispose();
  }
}

const story = KRASNODAR_PACKAGE.storyCards;
it("reaches the ordinary K02 bay by the service alley and the workshop bypass", () => {
  const { result, crossed } = runCard(story[1], "yard");
  expect(crossed).toEqual(["k02-yard", "k02-yard-link", "k02-market-link", "k02-split", "k02-bypass", "k02-bay"]);
  expect(result.lines.map(line => line.kind)).toEqual(["base", "service-tip"]);
});

it.each(["avenue", "yard", "show", "fine"] as const)("physically drives the selected %s route and settles the contract", mode => {
  const card = story[mode === "avenue" || mode === "yard" ? 0 : 1];
  const { crossed, result } = runCard(card, mode);
  if (mode === "avenue" || mode === "yard") {
    expect(crossed).toContain(mode === "yard" ? "k-yard-turn" : "k-avenue-signal");
    expect(result.lines.map(line => line.kind)).toEqual(["base", "service-tip"]);
  } else if (mode === "fine") {
    expect(result.lines.map(line => line.kind)).toEqual(["base", "fine"]);
    expect(result.lines[1].amount).toBe(-800);
  } else {
    const quality = result.metrics.showQuality ?? 0;
    expect(quality, JSON.stringify(result.metrics)).toBeGreaterThan(0);
    expect(result.lines.find(line => line.kind === "show-tip")).toMatchObject({ source: "timur", amount: Math.round(2000 * quality) });
  }
});

it.each([{ source: "new", path: "avenue" }, { source: "migrated", path: "yard" }] as const)(
  "drives K01–K06 by ordinary physics commands with a $source profile",
  ({ source, path }) => {
    const legacy = inspectLegacy({ [LEGACY_KEYS.v2]: JSON.stringify({ economyVersion: 1, money: 12000, deliveries: 17, mapId: "tokyo" }) });
    if (legacy.kind !== "automatic") throw new Error("Missing migrated profile");
    let profile = source === "new" ? newProfile("new") : migrateLegacy(legacy.source, "migrated");
    const chooseStarter = (commandId: string) => {
      expect(applyGarageCommand(profile, selectCar({ carId: SEASON_STARTER_CAR.id, commandId, expectedRevision: profile.revision })))
        .toMatchObject({ walletDelta: 0 });
    };
    if (source === "migrated") chooseStarter("migrated-starter");
    expect(resolveScene("K-A", profile)?.state).toBe("queued");
    expect(applyStoryCommand(profile, { sceneId: "K-A", sceneVersion: 1, kind: "exit", state: "seen", opId: "k-a" })).toBe(true);
    const scenes = [] as string[];
    for (const card of story) {
      const id = card.mission.missionId;
      expect(getMissionAccess(profile.career, id).kind).toBe("available");
      expect(profile.garage.selectedCarId).toBe(SEASON_STARTER_CAR.id);
      const { result } = runCard(card, id === "K02" ? "avenue" : path,
        profile.garage.ownedById.vaz2107turbo!.body);
      const delta = advanceCampaign(profile.career, result)!;
      expect(delta).toBeDefined();
      const before = balance(profile.wallet);
      const receipt = applySettlement(profile, result, false, true, { chapterCost: delta.chapterCost });
      expect(typeof receipt).toBe("object");
      if (typeof receipt === "string") throw new Error(receipt);
      expect(receipt.balanceAfter).toBe(before + receipt.lines.reduce((sum, line) => sum + line.amount, 0));
      expect(balance(profile.wallet)).toBe(receipt.balanceAfter);
      profile.career = delta.career;
      if (delta.eventId === "K-B" || delta.eventId === "K-C" || delta.eventId === "K-D") {
        const sceneId = delta.eventId;
        profile.story.eventIds.push(sceneId);
        scenes.push(sceneId);
        expect(resolveScene(sceneId, profile)?.state).toBe("queued");
        if (sceneId === "K-D") {
          const option = source === "new" ? "include" : "private";
          expect(applyStoryCommand(profile, { sceneId, sceneVersion: 1, kind: "choose", beatId: "choice",
            key: "publicPhoto", option, opId: "k-d-photo" })).toBe(true);
          expect(profile.story.choices.publicPhoto).toBe(option);
        }
      }
      if (id === "K04" && source === "new") {
        const quote = quotePurchase(profile, "ae86");
        expect(quote.reason).toBeNull();
        expect(applyGarageCommand(profile, buyCar({ ...quote, carId: "ae86", commandId: "chapter-ae86" }))).toMatchObject({ walletDelta: -30000 });
        profile = JSON.parse(JSON.stringify(profile));
        expect(profile.garage.selectedCarId).toBe("ae86");
        chooseStarter("continue-stock");
      }
    }
    expect(scenes).toEqual(["K-B", "K-C", "K-D"]);
    expect(profile.career.completedMissionIds).toEqual(["K01", "K02", "K03", "K04", "K05", "K06"]);
    expect(profile.career.pendingInvitationId).toBe("invite:S01");
    expect(arriveChapter(profile.career, "invite:S01")?.eventId).toBe("S-A");
  },
);

registerQA02("krasnodar", {
  K01: () => runCard(story[0], "avenue"),
  K02: () => runCard(story[1], "avenue"),
  K03: () => runCard(story[2], "avenue"),
  K04: () => runCard(story[3], "avenue"),
  K05: () => runCard(story[4], "avenue"),
  K06: () => runCard(story[5], "avenue"),
});
