import { RaceLine, ScriptedRival, type PilotCar } from "../../../race/rivals";
import { COAST, type DriveCommand } from "../../../vehicle/drive-command";
import type { SeasonCard } from "../../season-entry";
import type { PointXZ } from "../../types";
import { KRASNODAR_LAYOUT } from "./layout";

const road = (id: string) => KRASNODAR_LAYOUT.roads.find(candidate => candidate.id === id)!.points;
const point = (x: number, z: number) => ({ x, z });
export type DeliveryMode = "avenue" | "yard" | "show" | "fine";
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const yaw = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

class DeliveryPilot {
  private segment = 0;
  readonly line: RaceLine;
  constructor(points: PointXZ[]) {
    this.line = new RaceLine(points.filter((p, index) => !index || Math.hypot(p.x - points[index - 1].x, p.z - points[index - 1].z) > 0.1));
  }

  command(car: PilotCar, waitingAtRed: boolean, drift?: number): DriveCommand {
    const last = this.line.points.length - 2;
    const station = this.line.project(car.pos, this.segment, Math.min(last, this.segment + 2));
    this.segment = station.index;
    const remaining = this.line.stations.at(-1)! - station.s;
    const goal = this.line.points.at(-1)!;
    const distance = Math.hypot(goal.x - car.pos.x, goal.z - car.pos.z);
    const target = this.line.at(Math.min(this.line.stations.at(-1)!, station.s + 3 + car.speed * 0.25));
    const error = yaw(Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading - (drift ?? 0));
    const maxSpeed = remaining < 6 ? clamp(distance * 1.1, 0, 5) : Math.max(5, 14 - 14 * Math.abs(error));
    const stop = waitingAtRed || distance < 1;
    return { ...COAST, steer: stop ? 0 : -clamp(error * 2.8, -1, 1),
      throttle: stop ? 0 : clamp((maxSpeed - car.speed) * 0.32, 0, 1),
      brake: stop ? Number(car.speed > 0.2) : clamp((car.speed - maxSpeed) * 0.4, 0, 1) };
  }
}

export function createDeliveryPilot(card: SeasonCard, mode: DeliveryMode) {
  const { route, mission } = card;
  if (mission.family !== "delivery") throw new Error("Expected delivery");
  const [firstStop, secondStop] = mission.rules.stops;
  const id = card.mission.missionId;
  const yard = mode === "yard";
  const approach = yard
    ? [...road("k-bakery-origin").slice(1), ...road("k-yard-turn").slice(1)]
    : [...road("k-bakery-origin").slice(1), ...road("k-avenue-signal").slice(1, id === "K02" ? 4 : undefined)];
  const shop = mode === "show" ? [point(-11, -40), ...road("k-timur-yard").slice(1, 3), point(21, -16.5)]
    : [point(-11, -40), ...road("k-shop-bypass"), point(21, -16.5)];
  const market = road("k-market-street");
  const points = id === "K01" ? [...approach, ...road("k-bakery-junction").slice(1)]
    : id === "K02" ? [...approach, ...(yard ? [point(-49, 24), point(-27, 21), point(-14, 8), point(-11, -12)] : []), ...shop.slice(0, -1)]
    : [market[1], market[2], market[3]];
  let pilot = new DeliveryPilot([route.spawn, ...points, firstStop.bay]);
  let returning = false;
  return (car: PilotCar, stopIndex: number, waitingAtRed = false) => {
    if (stopIndex > 0 && !returning) {
      returning = true;
      pilot = new DeliveryPilot([{ ...car.pos }, point(-2, 60), ...road("k-stage-turnaround"), point(-29, 51),
        point(-56, 49), point(-72, 39), point(-79, 24), ...road("k-bakery-junction").slice(1), secondStop.bay]);
    }
    const drift = mode === "show" && car.pos.x >= 6 && car.pos.x < 18 && car.pos.z < -32 ? 0.35 : undefined;
    return pilot.command(car, waitingAtRed, drift);
  };
}

export function createCompetitionPilot(card: SeasonCard, chasing: boolean, strongerGrip = false) {
  const scenario = card.route.competition!;
  const line = new RaceLine(scenario.line);
  if (scenario.family === "sprint") {
    const k06 = card.mission.missionId === "K06";
    return new ScriptedRival(line, { ...scenario.sprint, overtakes: [],
      offset: scenario.sprint.offset.map((offset, index) => index < 2 ? -4 : k06 ? -2.75 : offset - 1.5),
      speed: scenario.sprint.speed.map(speed => speed + (k06 ? 1.35 : 1)) });
  }
  const script = chasing ? scenario.chase : scenario.lead;
  const drift = strongerGrip ? [0, -0.07, -0.25, -0.26, -0.29, -0.31, -0.31, -0.28, 0.18, 0.33, 0.35, 0.33, 0.27, 0.12, 0] : script.drift;
  const offset = strongerGrip ? script.offset.map(value => value * 0.42) : script.offset;
  return new ScriptedRival(line, { ...script, drift, offset, speed: script.speed.map(speed => speed + (chasing ? 3 : strongerGrip ? 1 : 0)) });
}
