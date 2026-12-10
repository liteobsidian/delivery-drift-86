import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { Car } from "../car";
import { DT, SEASON_STARTER_CAR } from "../config";
import { BuildingSpatialIndex } from "../building-spatial-index";
import { PUBLISHED_CONTENT } from "../missions/content/registry";
import { RoadSpatialIndex } from "../road-spatial-index";
import { COAST } from "../vehicle/drive-command";
import { World } from "../world";
import { CompetitionDriving } from "./competition-driving";
import { RaceLine, ScriptedRival } from "./rivals";
import type { GateDef } from "../missions/gates";

const published = PUBLISHED_CONTENT.flatMap(city => city.storyCards.filter(card => card.route.competition).map(card => ({
  label: card.mission.missionId, scenario: card.route.competition!, layout: city.layout, pace: 1,
})));
const starts = [...published, ...[published[0], published.at(-1)!].map(run =>
  ({ ...run, label: run.label + "-assisted", pace: run.scenario.calmerPace ?? 0.9 }))];

function runStart(config: typeof starts[number], fps: 30 | 60) {
  const { layout, scenario } = config;
  const world: World = Object.assign(Object.create(World.prototype), {
    layout, perimeter: layout.bounds, roadIndex: new RoadSpatialIndex(layout), buildingIndex: new BuildingSpatialIndex([]),
    deckSites: [], puddles: [], cobbles: [], ramps: [], lights: [],
  });
  const race = new CompetitionDriving(scenario, new Car(SEASON_STARTER_CAR), undefined, config.pace);
  const spy = vi.spyOn(race.rival, "step");
  const trace = [];
  try {
    const spawn = race.rival.pos.clone();
    for (let frame = 0; frame < 9 * fps; frame++) {
      for (let sub = 0; sub < 60 / fps; sub++) {
        const tick = frame * 60 / fps + sub;
        const input = { ...COAST, throttle: tick >= 180 && tick < 420 ? 0.85 : 0, brake: tick >= 420 ? 1 : 0 };
        race.step(DT, input, world, tick < 180);
        const command = spy.mock.calls.at(-1)![1];
        trace.push([tick, race.rivalDecision.kind, race.rivalDecision.segment, input.throttle, input.brake, command.throttle,
          command.brake, command.reverse, command.steer, command.handbrake, race.player.pos.x, race.player.pos.z,
          race.rival.pos.x, race.rival.airY, race.rival.pos.z, race.rival.hp]);
      }
    }
    expect(spawn.distanceTo(race.rival.pos)).toBeGreaterThan(1);
    return JSON.stringify(trace);
  } finally { spy.mockRestore(); race.player.dispose(); race.rival.dispose(); }
}

describe("published scripted starts", () => {
  it("covers the eighteen night stages and two assisted starts", () => expect(starts).toHaveLength(20));
  it.each(starts)("repeats $label with the same commands and trajectory at 30 and 60 fps", config => {
    const trace = runStart(config, 60);
    const digest = (samples: string) => createHash("sha256").update(samples).digest("hex");
    expect(digest(runStart(config, 30))).toBe(digest(trace));
    if (process.env.QA02_OUT) {
      const dir = join(process.env.QA02_OUT, "starts");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, config.label + ".json.gz"), gzipSync(JSON.stringify({
        mission: config.label, routeVersion: config.scenario.routeVersion, ticks: 540, frameRates: [30, 60],
        columns: ["tick", "decision", "segment", "playerThrottle", "playerBrake", "rivalThrottle", "rivalBrake",
          "rivalReverse", "rivalSteer", "rivalHandbrake", "playerX", "playerZ", "rivalX", "rivalY", "rivalZ", "rivalHP"],
        sha256: digest(trace), samples: JSON.parse(trace),
      })));
    }
  });
});

const straight = new RaceLine([{ x: 0, z: 0 }, { x: 0, z: 20 }, { x: 0, z: 75 }, { x: 0, z: 150 }]);
const gate: GateDef = { id: "finish", center: { x: 0, y: 0, z: 140 }, forwardXZ: { x: 0, z: 1 },
  halfWidth: 7, heightBand: [-1, 1], allowedEdges: ["lane"], layerId: 0, successors: [] };
function trafficDecision(otherX: number, otherZ: number, height: number, passOffset?: number, next: GateDef = gate) {
  const car = new Car(SEASON_STARTER_CAR), other = new Car(SEASON_STARTER_CAR);
  try {
    car.resetPose(0, 25, 0); car.vel.z = 15;
    other.resetPose(otherX, otherZ, 0, height);
    const pilot = new ScriptedRival(straight, { id: "two-lanes", role: "sprint", speed: [20, 20, 20, 20], offset: [0, 0, 0, 0],
      overtakes: passOffset === undefined ? undefined : [{ from: 0, to: 3, offset: passOffset }] });
    const command = pilot.command(car, other, 1, next, false, 1);
    return { command, decision: pilot.decision.kind };
  } finally { car.dispose(); other.dispose(); }
}

it("brakes for a stopped car ahead on the same road, allowing an underpass on another level", () => {
  expect(trafficDecision(0, 31, 0).command.brake).toBeGreaterThan(0);
  expect(trafficDecision(0, 31, 6).command).toEqual(trafficDecision(0, 120, 0).command);
});
it("can pass on either side, stays on line if the passing lane is occupied, and recovers a missed gate", () => {
  const left = trafficDecision(0, 38, 0, -4), right = trafficDecision(0, 38, 0, 4);
  expect(left.command.steer * right.command.steer).toBeLessThan(0);
  expect(trafficDecision(4, 38, 0, 4).command.steer).toBeCloseTo(0);
  const missed = trafficDecision(0, 100, 0, undefined, { ...gate, center: { x: 0, z: 12, y: 0 } });
  expect(missed.decision).toBe("recover");
  expect(missed.command.reverse).toBeGreaterThan(0);
});
