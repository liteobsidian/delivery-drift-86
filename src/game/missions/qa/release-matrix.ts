/// <reference types="node" />

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { Car } from "../../car";
import { CARS } from "../../config";
import { newOwnedCar, newProfile } from "../../profile/model";
import { applySettlement } from "../../profile/settlement";
import { CompetitionDriving } from "../../race/competition-driving";
import type { CarSpec, HeroModelKey } from "../../types";
import type { DriveCommand } from "../../vehicle/drive-command";
import type { World } from "../../world";
import { advanceCampaign } from "../campaign";
import { compileRunPlan, getStoryCard } from "../content/registry";
import { CHAPTERS, STORY_MISSIONS, type CityId } from "../content/manifest";
import { GateProgress, type GateProbes } from "../gates";
import type { SeasonRoute } from "../season-entry";
import { SeasonRun } from "../season-run";
import { settleAttempt } from "../settle";
import type { JudgeOutcome, RaceResult, RunPlan, VehicleState } from "../types";
import { PhysicalInput, type ControlDevice } from "./physical-input";
import { physicalCrash, wrongFinish, type GateWitness } from "./negative-drives";

const variants = ["stock", "mid"] as const;
type Variant = typeof variants[number];
const mid = CARS.find(car => car.glb === "silvia")!;
const reportDir = resolve(process.env.QA02_OUT ?? "/tmp/dd86-qa02");
const selected = new Set((process.env.QA02_STAGES ?? "").split(",").filter(Boolean));
type InputSample = [number, number, number, number, number, number, number];
type TraceSample = [number, number, number, number, number, number, number, number];
interface Flight {
  input: PhysicalInput;
  variant: Variant;
  tick: number;
  commands: InputSample[];
  motion: TraceSample[];
  poseResets: number[];
  rivalPath: [number, number, number, number, number, string][];
  gates: { id: string; tick: number; x: number; y: number; z: number }[];
  last?: VehicleState;
  carId?: HeroModelKey;
  result?: RaceResult;
  judge?: JudgeOutcome;
  world?: World;
  route: SeasonRoute;
  currentProbe?: GateProbes;
  gateWitnesses: GateWitness[];
}
let active: Flight | undefined;
const rounded = (number: number) => Number(number.toFixed(5));

export function qa02Car(original: CarSpec): Car {
  const flight = active;
  const car = new Car(flight?.variant === "mid" ? mid : original);
  if (!flight) return car;
  flight.carId = car.spec.glb;
  const reset = car.resetPose.bind(car);
  car.resetPose = (...args) => {
    flight.poseResets.push(flight.tick + 1);
    reset(...args);
  };
  const step = car.step.bind(car);
  car.step = (dt, wanted, world, arcadeDrift) => {
    const command: DriveCommand = flight.input.drive(wanted, car.speed);
    flight.tick++;
    const sample: InputSample = [flight.tick, command.steer, command.throttle, command.brake, command.reverse,
      Number(command.handbrake), Number(command.nitro)];
    const prior = flight.commands.at(-1);
    if (!prior || sample.slice(1).some((value, i) => value !== prior[i + 1])) flight.commands.push(sample);
    const movement = step(dt, command, world, arcadeDrift);
    flight.currentProbe = movement.motion?.from;
    flight.last = { carId: car.spec.glb, hp: car.hp, maxHp: 100, wrecked: car.wrecked };
    flight.world = world as World;
    if (flight.tick === 1 || flight.tick % 12 === 0 || movement.impact >= 3) {
      flight.motion.push([flight.tick, rounded(car.pos.x), rounded(car.airY), rounded(car.pos.z), rounded(car.heading),
        rounded(car.speed), rounded(car.cargo), rounded(car.hp)]);
    }
    return movement;
  };
  return car;
}

function recordRun(flight: Flight, run: () => unknown) {
  const runStep = SeasonRun.prototype.step;
  const raceStep = CompetitionDriving.prototype.step;
  const gates = GateProgress.prototype.advance;
  const hooks = [
    vi.spyOn(SeasonRun.prototype, "step").mockImplementation(function (this: SeasonRun, observed) {
      const result = runStep.call(this, observed);
      if (result) flight.result = result;
      return result;
    }),
    vi.spyOn(CompetitionDriving.prototype, "step").mockImplementation(function (this: CompetitionDriving, ...args) {
      const result = raceStep.apply(this, args);
      if (result.judge) flight.judge = result.judge;
      if (result.restartCountdown) flight.gateWitnesses = [];
      if (flight.tick === 1 || flight.tick % 12 === 0 || result.restartCountdown) {
        const { rival } = this;
        flight.rivalPath.push([flight.tick, rounded(rival.pos.x), rounded(rival.airY), rounded(rival.pos.z),
          rounded(rival.speed), this.rivalDecision.kind]);
      }
      return result;
    }),
    vi.spyOn(GateProgress.prototype, "advance").mockImplementation(function (this: GateProgress, ...args) {
      const [from, to, motion] = args;
      const result = gates.apply(this, args);
      if (result.length && from === flight.currentProbe) {
        const support = result.map(crossing => {
          const gate = flight.route.gates!.find(entry => entry.id === crossing.gateId)!;
          return { point: crossing.point, road: motion.supportAt(crossing.point, gate.allowedEdges) };
        });
        flight.gateWitnesses.push({ from, to, ids: result.map(entry => entry.gateId), motion: { ...motion,
          supportAt: (point, edges) => support.find(sample => sample.road && edges.includes(sample.road.edgeId)
            && Math.hypot(point.x - sample.point.x, point.y - sample.point.y, point.z - sample.point.z) < 1e-6)?.road ?? null,
        } });
      }
      for (const entry of result) flight.gates.push({ id: entry.gateId, tick: flight.tick - 1 + entry.fraction,
        x: rounded(entry.point.x), y: rounded(entry.point.y), z: rounded(entry.point.z) });
      return result;
    }),
  ];
  try {
    active = flight;
    run();
  } finally {
    active = undefined;
    for (const hook of hooks) hook.mockRestore();
    flight.input.dispose();
  }
}

function simulate(route: SeasonRoute, variant: Variant, device: ControlDevice, run: () => unknown) {
  const flight: Flight = { input: new PhysicalInput(device, "pilot"), variant, tick: 0, commands: [], motion: [], gates: [], rivalPath: [],
    poseResets: [], route, gateWitnesses: [] };
  let checkError = "";
  try {
    recordRun(flight, run);
  } catch (error) {
    checkError = error instanceof Error ? error.message : String(error);
  }
  return { flight, checkError };
}

function settleFlight(plan: RunPlan, flight: Flight, attemptId: string): RaceResult | undefined {
  const judged = flight.judge && flight.last ? {
    ...flight.judge, elapsedTicks: flight.judge.eventTick, vehicle: flight.last, violations: [],
  } : undefined;
  const outcome = flight.result ?? judged;
  if (!outcome) return;
  const { replay: _, ...metrics } = outcome.metrics;
  return settleAttempt(plan, { ...outcome, metrics, attemptId });
}

function collect(cityId: CityId, id: string, variant: Variant, device: ControlDevice, run: () => unknown) {
  const card = getStoryCard(id);
  if (!card) throw new Error(`No published mission ${id}`);
  const { flight, checkError } = simulate(card.route, variant, device, run);
  const carId = flight.carId ?? (variant === "mid" ? mid.glb : "vaz2107turbo");
  const plan = compileRunPlan(card, { carId, tune: {} });
  const result = settleFlight(plan, flight, `qa02-${id}-${variant}-${device}`);
  const completed = result?.status === (card.mission.family === "delivery" ? "completed" : "won");
  const travelled = flight.motion.reduce((distance, point, index) => {
    const previous = flight.motion[index - 1];
    const resetBetween = previous && flight.poseResets.some(tick => tick > previous[0] && tick <= point[0]);
    return distance + (previous && !resetBetween ? Math.hypot(point[1] - previous[1], point[3] - previous[3]) : 0);
  }, 0);
  const coverage = flight.input.events > 0 && travelled > 10 && flight.commands.some(cmd => cmd[2] > 0);
  const profile = newProfile("qa02-matrix");
  profile.garage.ownedById[carId] ??= newOwnedCar();
  profile.career.completedMissionIds = STORY_MISSIONS.slice(0, STORY_MISSIONS.findIndex(mission => mission.id === id)).map(mission => mission.id);
  profile.career.invitationId = CHAPTERS.find(chapter => chapter.cityId === cityId)!.missions[0].id;
  const advancement = result && advanceCampaign(profile.career, result);
  const receipt = result && applySettlement(profile, result, false, true, { chapterCost: advancement?.chapterCost });
  let negative;
  if (process.env.QA02_NEGATIVES === "1" && variant === "stock" && device === "keyboard" && flight.world) {
    const wrong = wrongFinish(card, flight.world, flight.gateWitnesses);
    const crash = physicalCrash(plan, card, flight.world);
    const replay = simulate(card.route, variant, device, run);
    const archivePlan = { ...plan, launch: "archive" as const, rewardKey: undefined };
    const repeated = settleFlight(archivePlan, replay.flight, `qa02-${id}-repeat`);
    const sameDriving = JSON.stringify(replay.flight.motion) === JSON.stringify(flight.motion)
      && JSON.stringify(replay.flight.commands) === JSON.stringify(flight.commands)
      && JSON.stringify(replay.flight.poseResets) === JSON.stringify(flight.poseResets)
      && JSON.stringify(replay.flight.rivalPath) === JSON.stringify(flight.rivalPath);
    negative = { wrong, crash, repeat: { passed: Boolean(completed && repeated && repeated.status === result?.status
      && repeated.elapsedTicks === result.elapsedTicks && sameDriving && !repeated.lines.length), sameDriving,
      result: repeated, fixedTicks: replay.flight.tick, adapterEvents: replay.flight.input.events } };
  }
  const row = {
    sha: process.env.QA02_SHA, dirtyWorktree: process.env.QA02_DIRTY === "1", runId: process.env.QA02_RUN,
    cityId, missionId: id, routeVersion: card.mission.routeVersion, variant, carId,
    tune: plan.vehicle.tune, device, tickRate: 60, adapterEvents: flight.input.events, fixedTicks: flight.tick,
    result, receipt, passed: completed && coverage && !checkError, checkError, negative,
    commandColumns: ["tick", "steer", "gas", "brake", "reverse", "handbrake", "nitro"],
    motionColumns: ["tick", "x", "y", "z", "heading", "signedSpeed", "cargo", "hp"],
    commands: flight.commands, motion: flight.motion, gates: flight.gates, travelled, poseResets: flight.poseResets,
    rivalColumns: ["tick", "x", "y", "z", "signedSpeed", "decision"], rivalPath: flight.rivalPath,
  };
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(resolve(reportDir, `${id}-${variant}-${device}.json`), JSON.stringify(row));
  expect(row.passed, `${id} ${variant}/${device}: ${result?.status ?? "no result"} · ${result?.reason ?? ""} · ${checkError}`).toBe(true);
  if (negative) expect([negative.wrong.passed, negative.crash.passed, negative.repeat.passed],
    `${id} wrong finish / wreck / physical archive repeat`).toEqual([true, true, true]);
}

export function registerQA02(cityId: CityId, stages: Record<string, () => unknown>): void {
  if (process.env.QA02 !== "1") return;
  for (const [id, run] of Object.entries(stages)) {
    if (selected.size && !selected.has(id)) continue;
    for (const variant of variants) for (const device of ["keyboard", "touch"] as const) {
      if (process.env.QA02_CAR && process.env.QA02_CAR !== variant
        || process.env.QA02_DEVICE && process.env.QA02_DEVICE !== device) continue;
      it(`QA-02 ${id} ${variant} ${device}`, () => collect(cityId, id, variant, device, run), 120000);
    }
  }
}
