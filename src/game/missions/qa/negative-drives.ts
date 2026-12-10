import { BuildingSpatialIndex } from "../../building-spatial-index";
import { Car } from "../../car";
import { DT, SEASON_STARTER_CAR } from "../../config";
import { CompetitionDriving } from "../../race/competition-driving";
import { COAST } from "../../vehicle/drive-command";
import type { World } from "../../world";
import { GateProgress, type GateMotionSegment, type GateProbes } from "../gates";
import type { SeasonCard } from "../season-entry";
import { SeasonRun } from "../season-run";
import type { RunPlan } from "../types";
import { PhysicalInput } from "./physical-input";

const turn = (aim: number, heading: number) => {
  const relative = aim - heading;
  return -Math.max(-1, Math.min(1, Math.atan2(Math.sin(relative), Math.cos(relative)) * 2.4));
};

export interface GateWitness {
  from: GateProbes;
  to: GateProbes;
  motion: GateMotionSegment;
  ids: readonly string[];
}

export function wrongFinish(card: SeasonCard, world: World, witnessedRoute: readonly GateWitness[]) {
  const recordedFinish = witnessedRoute.at(-1)?.ids.at(-1);
  const finish = card.route.gates!.find(gate => gate.id === recordedFinish && !gate.successors.length)
    ?? card.route.gates!.at(-1)!;
  const { center, forwardXZ } = finish;
  const car = new Car(SEASON_STARTER_CAR);
  const input = new PhysicalInput("keyboard");
  const x = center.x + forwardXZ.x * 8, z = center.z + forwardXZ.z * 8;
  const y = world.roadSupportAt(x, z, center.y + 0.3, finish.allowedEdges)?.height ?? center.y;
  car.resetPose(x, z, Math.atan2(-forwardXZ.x, -forwardXZ.z), y);
  const gate = new GateProgress(card.route.gates!, card.route.firstGates!);
  const approach = [];
  for (const witness of witnessedRoute) {
    if (witness.ids.includes(finish.id)) break;
    approach.push(...gate.advance(witness.from, witness.to, witness.motion).map(crossing => crossing.gateId));
  }
  const ordinaryApproach = gate.nextGateIds.includes(finish.id) && approach.length > 0;
  let tick = 0, crossed = false;
  const distance = (at: { x: number; z: number }) => (at.x - center.x) * forwardXZ.x + (at.z - center.z) * forwardXZ.z;
  const trace = [];
  try {
    for (; tick < 240 && !crossed; tick++) {
      const command = input.drive({ ...COAST, throttle: 0.7 }, car.speed);
      const movement = car.step(DT, command, world);
      if (tick % 12 === 0) trace.push([tick, car.pos.x, car.airY, car.pos.z]);
      if (!movement.motion) continue;
      const { from, to } = movement.motion;
      const probe = finish.probe ?? "center";
      crossed = distance(from[probe]) > 0 && distance(to[probe]) <= 0;
      gate.advance(from, to, { tick, kind: "drive", gear: car.speed < -0.5 ? "reverse" : "forward",
        supportAt: (at, edges) => world.roadSupportAt(at.x, at.z, at.y, edges) });
    }
    return { passed: ordinaryApproach && crossed && !gate.complete, ordinaryApproach, approach,
      crossed, accepted: gate.complete, finish: finish.id, tick, trace, isolatedMotion: "opposite direction after replaying legal approach gates" };
  } finally { input.dispose(); car.dispose(); }
}

export function physicalCrash(plan: RunPlan, card: SeasonCard, world: World) {
  const car = new Car(SEASON_STARTER_CAR);
  const input = new PhysicalInput("keyboard");
  const { x, z, heading } = card.route.spawn;
  car.resetPose(x, z, heading, card.route.competition?.playerSpawn.elevation);
  // A previously damaged vehicle makes the reproducible collision terminal.
  car.hp = 1.5;
  const competition = card.route.competition ? new CompetitionDriving(card.route.competition, car) : undefined;
  // With tandem judging, a car that leaves the course is stopped before reaching
  // a distant city wall. Place the crash obstacle on its normal starting lane.
  const obstacle = competition ? { x: x + Math.sin(heading) * 13, z: z + Math.cos(heading) * 13,
    width: 2.8, depth: 1.1, rotation: -heading } : undefined;
  let terrain = world;
  if (obstacle) {
    const radius = Math.hypot(obstacle.width, obstacle.depth) / 2;
    const blockers = new BuildingSpatialIndex([{ minX: obstacle.x - radius, maxX: obstacle.x + radius,
      minZ: obstacle.z - radius, maxZ: obstacle.z + radius, topY: car.airY + 4, collisionRect: obstacle }]);
    terrain = Object.create(world) as World;
    terrain.collideBuildings = (position, hullRadius, velocity, height = 0) => {
      const normal = world.collideBuildings(position, hullRadius, velocity, height);
      const obstruction = blockers.resolve(blockers.query(position.x, position.z, hullRadius), position, hullRadius, velocity, height);
      return Math.max(normal, obstruction);
    };
  }
  const vehicle = () => ({ carId: car.spec.glb, hp: car.hp, maxHp: 100, wrecked: car.hp <= 0, ...competition?.body });
  const run = new SeasonRun("qa02-crash", plan, vehicle());
  while (run.countdownTicks) {
    competition?.step(DT, COAST, terrain, true);
    run.tickCountdown();
  }
  const bounds = world.perimeter;
  const nearest = [
    { remaining: x - bounds.minX, x: bounds.minX - 18, z },
    { remaining: bounds.maxX - x, x: bounds.maxX + 18, z },
    { remaining: z - bounds.minZ, x, z: bounds.minZ - 18 },
    { remaining: bounds.maxZ - z, x, z: bounds.maxZ + 18 },
  ].sort((a, b) => a.remaining - b.remaining)[0];
  const trace = [];
  let hit = 0;
  try {
    for (let tick = 0; tick < plan.rules.timeLimit * 60 && !run.result; tick++) {
      const aim = Math.atan2(nearest.x - car.pos.x, nearest.z - car.pos.z);
      const steer = obstacle ? 0 : turn(aim, car.heading);
      const command = input.drive({ ...COAST, steer, throttle: Math.abs(steer) > 0.77 && car.speed > 5 ? 0 : 1 }, car.speed);
      const raceFrame = competition?.step(DT, command, terrain, false);
      const move = competition ? undefined : car.step(DT, command, world);
      const flooded = car.airY <= 0 && world.isOpenWater(car.pos.x, car.pos.z);
      const impact = raceFrame?.impact ?? move?.impact ?? 0;
      if (move && impact > 3) car.damageCar(impact * 0.9);
      hit = Math.max(hit, impact);
      if (tick % 12 === 0 || impact > 3) trace.push([tick, car.pos.x, car.airY, car.pos.z, impact, car.hp]);
      if (flooded) car.damageCar(car.hp);
      const support = world.roadSupportAt(car.pos.x, car.pos.z, car.airY);
      run.step({ vehicle: vehicle(), position: { x: car.pos.x, z: car.pos.z, layerId: support?.layerId ?? null },
        speed: car.speed, flooded, judge: raceFrame?.judge, deferCompetitionFailure: !!competition });
      if (raceFrame?.restartCountdown) for (let countdown = 0; countdown < 180; countdown++) {
        competition?.step(DT, COAST, terrain, true);
      }
    }
    const result = run.result;
    // In a race the other car must also reach a real judge decision.
    const fault = competition ? Boolean(result && ["lost", "failed", "tied"].includes(result.status) && result.vehicle.hp <= 0)
      : Boolean(result && ["destroyed", "flooded"].includes(result.reason));
    const { replay: _, ...metrics } = result?.metrics ?? {};
    return { passed: fault && result?.lines.length === 0, result: result && { ...result, metrics }, impact: hit, trace,
      judge: competition ? "competition" : "delivery", startingHp: 1.5, simulatedTrackObstacle: obstacle };
  } finally { input.dispose(); competition?.rival.dispose(); car.dispose(); }
}
