import { RaceLine, ScriptedRival, type PilotCar } from "../../../race/rivals";
import { COAST, type DriveCommand } from "../../../vehicle/drive-command";
import type { SeasonCard } from "../../season-entry";
import type { PointXZ } from "../../types";
import { boulevard, displayArc, displayBypass, finalCommon, finalInside, finalStart,
  frameBay, frameOrigin, frameRoad, intake, overpass, terminal, transfer } from "./layout";

export type DeliveryMode = "boulevard" | "terminal" | "overpass" | "street" | "show";
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
class Pilot {
  private segment = 0;
  private readonly line: RaceLine;
  constructor(points: readonly PointXZ[]) {
    this.line = new RaceLine(points.filter((point, index) => !index
      || Math.hypot(point.x - points[index - 1].x, point.z - points[index - 1].z) > 0.1));
  }
  command(car: PilotCar, waitingAtGate = false, offset = 0): DriveCommand {
    const stations = this.line.stations;
    const goalDist = stations.at(-1)!;
    const station = this.line.project(car.pos, this.segment, Math.min(this.line.points.length - 2, this.segment + 2));
    this.segment = station.index;
    const goal = this.line.points.at(-1)!;
    const distance = Math.hypot(goal.x - car.pos.x, goal.z - car.pos.z);
    const target = this.line.at(Math.min(goalDist, station.s + 3 + car.speed * 0.25));
    const yaw = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading - offset;
    const error = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const maxSpeed = goalDist - station.s < 6 ? clamp(distance * 1.1, 0, 5) : Math.max(5, 14 - 14 * Math.abs(error));
    const stop = waitingAtGate || distance < 1;
    return { ...COAST, handbrake: !stop && offset !== 0 && car.speed > 7, steer: stop ? 0 : -clamp(error * 2.8, -1, 1),
      throttle: stop ? 0 : clamp((maxSpeed - car.speed) * 0.32, 0, 1),
      brake: stop ? Number(car.speed > 0.2) : clamp((car.speed - maxSpeed) * 0.4, 0, 1) };
  }
}

export function createPortDeliveryPilot(card: SeasonCard, mode: DeliveryMode) {
  const { mission, route } = card;
  if (mission.family !== "delivery") throw new Error("Expected delivery");
  const { stops } = mission.rules;
  const id = mission.missionId;
  const turn = mode === "terminal" ? terminal.points : boulevard.points.map((point, index) =>
    index === 2 || index === 3 ? { x: point.x - 3.2, z: point.z } : point);
  const apron = mode === "show" ? displayArc.points : displayBypass.points;
  let pilot = new Pilot(id === "Y02" ? [route.spawn, stops[0].bay]
    : [route.spawn, ...intake.points.slice(1), ...turn, ...transfer.points.slice(1), ...apron, stops[0].bay]);
  let secondStop = false;
  return (car: PilotCar, stopIndex: number, gateClosed: boolean) => {
    if (id === "Y02" && !secondStop && stopIndex === 1) {
      secondStop = true;
      const branch = mode === "overpass" ? overpass : frameRoad;
      pilot = new Pilot([{ ...car.pos }, ...frameOrigin.points.slice(1), ...branch.points.slice(1), ...frameBay.points.slice(1, 2), stops[1].bay]);
    }
    const waiting = mode === "terminal" && gateClosed && car.pos.x > -124 && car.pos.z > -100 && car.pos.z < -92.5;
    const drift = mode === "show" && car.pos.x > -31 && car.pos.x < -18 && car.pos.z < 45 ? -0.4 : 0;
    return pilot.command(car, waiting, drift);
  };
}

export function createPortCompetitionPilot(card: SeasonCard, chasing: boolean, inside: boolean, strongerGrip = false) {
  const id = card.mission.missionId;
  const scenario = card.route.competition!;
  if (scenario.family === "sprint") {
    const line = inside ? new RaceLine([...finalStart.points, ...finalInside.points.slice(1), ...finalCommon.points.slice(1)]) : new RaceLine(scenario.line);
    const referenceSpeed = inside ? scenario.sprint.speed.filter((_, index) => index !== 6) : scenario.sprint.speed;
    return new ScriptedRival(line, { ...scenario.sprint, overtakes: [],
      offset: line.points.map((_, index) => index < 3 ? -4 : id === "Y03" ? scenario.sprint.offset[index] - 1.6 : -2),
      speed: referenceSpeed.map(speed => speed + (inside ? 2 : id === "Y03" ? 2.8 : 1.2)) });
  }
  const script = chasing ? scenario.chase : scenario.lead;
  const drift = strongerGrip ? [0, -0.07, -0.25, -0.26, -0.29, -0.31, -0.31, -0.28, 0.18, 0.33, 0.35, 0.33, 0.27, 0.12, 0] : script.drift;
  const offset = strongerGrip ? script.offset.map(value => value * 0.42) : script.offset;
  return new ScriptedRival(new RaceLine(scenario.line), { ...script, drift, offset, speed: script.speed.map(speed => speed + (chasing ? 3 : strongerGrip ? 1 : 0)) });
}
