import { expect, it } from "vitest";
import { Car } from "../car";
import { DT, SEASON_STARTER_CAR } from "../config";
import { BuildingSpatialIndex } from "../building-spatial-index";
import { generateCityBuildingSites } from "../city-building-layout";
import { K03_COMPETITION, K05_COMPETITION } from "../missions/content/krasnodar/competition";
import { KRASNODAR_LAYOUT } from "../missions/content/krasnodar/layout";
import { RoadSpatialIndex } from "../road-spatial-index";
import { COAST, type DriveCommand } from "../vehicle/drive-command";
import { World } from "../world";
import { CompetitionDriving, type TandemPassReport } from "./competition-driving";
import { ScriptedRival } from "./rivals";
import type { SprintState } from "./sprint";

const flatRoad = new RoadSpatialIndex(KRASNODAR_LAYOUT);
const obstacles = [...generateCityBuildingSites(KRASNODAR_LAYOUT, flatRoad), ...KRASNODAR_LAYOUT.landmarks];
const world: World = Object.assign(Object.create(World.prototype), {
  layout: KRASNODAR_LAYOUT, perimeter: KRASNODAR_LAYOUT.bounds, roadIndex: flatRoad, deckSites: [],
  buildingIndex: new BuildingSpatialIndex(obstacles.map(site => {
    const rx = (Math.abs(Math.cos(site.rotation)) * site.width + Math.abs(Math.sin(site.rotation)) * site.depth) / 2;
    const rz = (Math.abs(Math.sin(site.rotation)) * site.width + Math.abs(Math.cos(site.rotation)) * site.depth) / 2;
    return { minX: site.x - rx, maxX: site.x + rx, minZ: site.z - rz, maxZ: site.z + rz, topY: 9,
      collisionRect: { x: site.x, z: site.z, width: site.width, depth: site.depth, rotation: site.rotation } };
  })),
  puddles: [], cobbles: [], ramps: [],
});

it("finishes K03 in two physical cars and records their exact finish samples", () => {
  const scenario = K03_COMPETITION;
  if (scenario.family !== "sprint") throw new Error("Missing K03");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const driver = new ScriptedRival(race.line, {
    ...scenario.sprint, offset: scenario.sprint.offset.map((offset, index) => index < 2 ? -4 : offset - 1.5),
    speed: scenario.sprint.speed.map(speed => speed + 1.0), overtakes: [],
  });
  for (let tick = 0; tick < 180; tick++) race.step(DT, COAST, world, true);
  let frame;
  let finishBody;
  for (let tick = 0; tick < 84 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
    if (!race.nextGate && !frame.judge && !finishBody) {
      finishBody = race.body;
      // The computer takes the wheel to clear the line. A later impact must
      // not be charged to the driver who already finished.
      car.damageCar(15);
    }
  }
  expect(finishBody).toBeDefined();
  expect(race.body).toEqual(finishBody);
  const scores = frame?.judge?.metrics.sprint as SprintState;
  expect(scores?.player.finish?.crossing.gateId, JSON.stringify(scores?.player)).toBe("k03-finish");
  expect(scores?.rival.finish?.crossing.gateId, JSON.stringify(scores?.rival)).toBe("k03-finish");
  expect(scores.player.raw).toBeLessThan(scores.rival.raw!);
  expect(frame?.judge?.status).toBe("won");
  expect(frame?.judge?.metrics.recordElapsedTicks).toBeCloseTo(scores.player.adjusted! * 60, 10);
  car.dispose();
  race.rival.dispose();
});

it.each([
  { mode: "standard", rivalPace: undefined },
  { mode: "calmer", rivalPace: K05_COMPETITION.calmerPace },
])("wins both K05 roles at $mode pace", ({ rivalPace }) => {
  const scenario = K05_COMPETITION;
  if (scenario.family !== "tandem") throw new Error("Missing K05");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car, undefined, rivalPace);
  const playerScript = (chasing: boolean) => {
    const script = chasing ? scenario.chase : scenario.lead;
    return { ...script, speed: script.speed.map(speed => speed + (chasing ? 3 : 0)) };
  };
  let driver = new ScriptedRival(race.line, playerScript(false));
  let frame;
  let transitions = 0;
  for (let tick = 0; tick < 8 * 60 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
    if (frame.restartCountdown) {
      transitions++;
      driver = new ScriptedRival(race.line, playerScript(race.hudText.includes("Преследующий")));
      for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, world, true);
    }
  }
  const pairs = frame?.judge?.metrics.tandem as TandemPassReport[][] | undefined;
  expect(frame?.judge?.status, JSON.stringify(pairs?.map(pair => pair.map(pass => [pass.player.score, pass.rival.score])))).toBe("won");
  expect(transitions).toBe(1);
  expect(pairs?.length).toBe(1);
  expect(frame?.judge?.metrics.score).toBe(pairs?.at(-1)?.reduce((total, pass) => total + pass.player.score, 0));
  expect(pairs?.[0], JSON.stringify(pairs?.map(pair => pair.map(pass => [pass.player.faults, pass.rival.faults])))).toMatchObject([
    { player: { role: "lead", completed: true, perZone: [{ requiredDrift: true }, { requiredDrift: true }] },
      rival: { role: "chase", completed: true, perZone: [{ requiredDrift: true }, { requiredDrift: true }] } },
    { player: { role: "chase", completed: true, perZone: [{ requiredDrift: true }, { requiredDrift: true }] },
      rival: { role: "lead", completed: true, perZone: [{ requiredDrift: true }, { requiredDrift: true }] } },
  ]);
  car.dispose();
  race.rival.dispose();
});

it.each([
  { error: "a late start and a lift", startDelay: 48, correctionTicks: 36, holdTicks: 8, brake: false, chaseSpeedBonus: 0 },
  { error: "an unexpected brake", startDelay: 45, correctionTicks: 35, holdTicks: 5, brake: true, chaseSpeedBonus: 3 },
  { error: "a longer late start and lift", startDelay: 54, correctionTicks: 42, holdTicks: 8, brake: false, chaseSpeedBonus: 0 },
])("finishes both K05 roles after $error and meets the club target", ({ startDelay, correctionTicks, holdTicks, brake, chaseSpeedBonus }) => {
  const scenario = K05_COMPETITION;
  if (scenario.family !== "tandem") throw new Error("Missing K05");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const pilotForRole = () => {
    const script = chasing ? scenario.chase : scenario.lead;
    return new ScriptedRival(race.line, {
      ...script,
      speed: script.speed.map(speed => speed + (chasing ? chaseSpeedBonus : 0)),
    });
  };
  let chasing = false;
  let pilot = pilotForRole();
  let elapsed = 0;
  let remainingCorrection = correctionTicks;
  let correcting = false;
  let held: DriveCommand = COAST;
  let frame;
  try {
    for (let tick = 0; tick < 8 * 60 * 60 && !frame?.judge; tick++) {
      if (chasing && race.nextGate?.id === "k05-arc-a-inner") correcting = true;
      if (elapsed % holdTicks === 0) held = pilot.command(car, race.rival, elapsed, race.nextGate, false, 1);
      let command = held;
      if (chasing && elapsed < startDelay) command = COAST;
      else if (chasing && correcting && remainingCorrection > 0) {
        remainingCorrection--;
        command = { ...held, throttle: 0, handbrake: false, brake: brake ? 1 : held.brake };
      }
      // Keyboard buttons have a single pressed value and are held across consecutive ticks.
      frame = race.step(DT, {
        ...command,
        steer: Math.abs(command.steer) < 0.26 ? 0 : Math.sign(command.steer),
        throttle: Number(command.throttle >= 0.32),
        brake: Number(command.brake >= 0.32),
      }, world, false);
      elapsed++;
      if (frame.restartCountdown) {
        chasing = race.hudText.includes("Преследующий");
        pilot = pilotForRole();
        elapsed = 0;
        remainingCorrection = correctionTicks;
        correcting = false;
        held = COAST;
        for (let pause = 0; pause < 180; pause++) race.step(DT, COAST, world, true);
      }
    }
    const pairs = frame?.judge?.metrics.tandem as TandemPassReport[][] | undefined;
    const diagnostic = JSON.stringify(pairs?.map(pair => pair.map(({ player, rival }) => ({
      role: player.role, score: player.score, rival: rival.score, faults: player.faults, zones: player.perZone,
    }))));
    expect(pairs?.[0], diagnostic).toMatchObject([
      { player: { role: "lead", completed: true, perZone: expect.arrayContaining([expect.objectContaining({ requiredDrift: true })]) } },
      { player: { role: "chase", completed: true, perZone: expect.arrayContaining([expect.objectContaining({ requiredDrift: true })]) } },
    ]);
    expect(frame?.judge, diagnostic).toMatchObject({ status: "won", reason: "club-score", metrics: { clubTarget: 100 } });
    expect(pairs, diagnostic).toHaveLength(1);
  } finally {
    car.dispose();
    race.rival.dispose();
  }
});

it("reports a real K03 nose crossing during the countdown as a one-time two-second penalty", () => {
  const scenario = K03_COMPETITION;
  if (scenario.family !== "sprint") throw new Error("Missing K03");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const driver = new ScriptedRival(race.line, {
    ...scenario.sprint, offset: scenario.sprint.offset.map((offset, index) => index < 2 ? -4 : offset - 1.5),
    speed: scenario.sprint.speed.map(speed => speed + 1.0), overtakes: [],
  });
  for (let tick = 0; tick < 180; tick++) race.step(DT, { ...COAST, throttle: 1 }, world, true);
  let frame;
  for (let tick = 0; tick < 84 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
  }
  const scores = frame?.judge?.metrics.sprint as SprintState;
  expect(scores.player.finish?.crossing.gateId).toBe("k03-finish");
  expect(scores.player.falseStart).toBe(true);
  expect(scores.player.adjusted! - scores.player.raw!).toBeCloseTo(2, 10);
  expect(scores.rival.falseStart).toBe(false);
  expect(frame?.judge?.metrics.recordElapsedTicks).toBeCloseTo(scores.player.adjusted! * 60, 10);
  car.dispose();
  race.rival.dispose();
});

it("reports a strong contact, restarts the same K05 role, and does not settle the match on impact", () => {
  const scenario = K05_COMPETITION;
  if (scenario.family !== "tandem") throw new Error("Missing K05");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  race.rival.resetPose(car.pos.x - 7, car.pos.z, car.heading);
  race.rival.vel.x = 27;
  let frame;
  for (let tick = 0; tick < 50 && !frame?.restartCountdown; tick++) frame = race.step(DT, COAST, world, false);
  expect(frame?.restartCountdown).toContain("Повтор проезда");
  expect(frame?.judge).toBeUndefined();
  expect(race.hudText).toContain("Проезд 1/2 · Ведущий");
  expect(race.player.pos.x).toBe(scenario.playerSpawn.x);
  expect(race.rival.pos.x).toBe(scenario.rivalSpawn.x);
  car.dispose();
  race.rival.dispose();
});

it("lets Костян pass a slower moving car in the marked K03 corridor and still finish the course", () => {
  const scenario = K03_COMPETITION;
  if (scenario.family !== "sprint") throw new Error("Missing K03");
  const car = new Car(SEASON_STARTER_CAR);
  const race = new CompetitionDriving(scenario, car);
  const driver = new ScriptedRival(race.line, {
    ...scenario.sprint, offset: scenario.sprint.offset.map((offset, index) => index < 2 ? -4 : index > 13 ? 1.8 : offset - 1.5),
    speed: scenario.sprint.speed.map((speed, index) => index >= 15 && index <= 17 ? 7 : speed + 1.6), overtakes: [],
  });
  let passed = false;
  let frame;
  for (let tick = 0; tick < 84 * 60 && !frame?.judge; tick++) {
    frame = race.step(DT, driver.command(car, race.rival, tick, race.nextGate, false, 1), world, false);
    passed ||= race.rivalDecision.kind === "pass";
  }
  expect(passed).toBe(true);
  expect(frame?.judge?.status).toBe("lost");
  const scores = frame?.judge?.metrics.sprint as SprintState;
  expect(scores.rival.finish?.crossing.gateId).toBe("k03-finish");
  expect(scores.player.finish?.crossing.gateId).toBe("k03-finish");
  expect(car.hp).toBe(100);
  expect(race.rival.hp).toBe(100);
  car.dispose();
  race.rival.dispose();
});

it("drives the K03 rival at the authored calmer pace without changing its gates or judge", () => {
  const scenario = K03_COMPETITION;
  if (scenario.family !== "sprint") throw new Error("Missing K03");
  const run = (pace?: number) => {
    const player = new Car(SEASON_STARTER_CAR);
    const race = new CompetitionDriving(scenario, player, undefined, pace);
    const driver = new ScriptedRival(race.line, {
      ...scenario.sprint, offset: scenario.sprint.offset.map((offset, index) => index < 2 ? -4 : offset - 1.5),
      speed: scenario.sprint.speed.map(speed => speed + 1), overtakes: [],
    });
    try {
      let frame;
      for (let tick = 0; tick < 84 * 60 && !frame?.judge; tick++) {
        frame = race.step(DT, driver.command(player, race.rival, tick, race.nextGate, false, 1), world, false);
      }
      return frame?.judge?.metrics.sprint as SprintState;
    } finally {
      race.player.dispose();
      race.rival.dispose();
    }
  };
  const standard = run();
  const calm = run(scenario.calmerPace);
  expect(standard.rival.finish?.crossing.gateId).toBe("k03-finish");
  expect(calm.rival.finish?.crossing.gateId).toBe("k03-finish");
  expect(calm.rival.splits.map(split => split.gateId)).toEqual(standard.rival.splits.map(split => split.gateId));
  expect(calm.rival.raw).toBeGreaterThan(standard.rival.raw! + 1);
});
