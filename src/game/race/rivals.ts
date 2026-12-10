import type { Car } from "../car";
import type { GateDef } from "../missions/gates";
import type { PointXZ } from "../missions/types";
import { COAST, type DriveCommand } from "../vehicle/drive-command";

export type PilotCar = Pick<Car, "heading" | "speed" | "hp"> & {
  pos: Readonly<PointXZ>;
  airY?: number;
  vel: Readonly<Pick<Car["vel"], "x" | "z" | "length">>;
  spec: Readonly<Pick<Car["spec"], "brake">>;
  trafficFootprint: Readonly<Pick<Car["trafficFootprint"], "halfLength">>;
};

export type RivalRole = "sprint" | "lead" | "chase";
export interface RivalScript {
  id: string;
  role: RivalRole;
  speed: readonly number[];
  offset: readonly number[];
  drift?: readonly number[];
  overtakes?: readonly { from: number; to: number; offset: number }[];
}
export interface Station extends PointXZ { index: number; s: number; lateral: number; dx: number; dz: number }
export interface RivalDecision { kind: "line" | "brake" | "pass" | "recover" | "hold"; segment: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const angle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));

export class RaceLine {
  readonly stations: readonly number[];

  constructor(readonly points: readonly PointXZ[]) {
    const stations = [0];
    points.slice(1).forEach((point, index) => {
      stations.push(stations[index] + Math.hypot(point.x - points[index].x, point.z - points[index].z));
    });
    this.stations = stations;
  }

  at(s: number): Station {
    const i = this.stations.findIndex(value => value > s);
    const index = i > 0 ? i - 1 : s < 0 ? 0 : this.points.length - 2;
    const a = this.points[index], b = this.points[index + 1], length = this.stations[index + 1] - this.stations[index];
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    return { x: a.x + dx * (s - this.stations[index]), z: a.z + dz * (s - this.stations[index]), index, s, dx, dz, lateral: 0 };
  }

  project(point: PointXZ, first = 0, last = this.points.length - 2): Station {
    let best!: Station;
    let distance = Infinity;
    for (let i = first; i <= last; i++) {
      const start = this.at(this.stations[i]);
      const along = clamp((point.x - start.x) * start.dx + (point.z - start.z) * start.dz,
        i === 0 ? -12 : 0, this.stations[i + 1] - start.s);
      const x = start.x + start.dx * along, z = start.z + start.dz * along;
      const d = Math.hypot(point.x - x, point.z - z);
      if (d >= distance) continue;
      distance = d;
      best = { ...start, x, z, s: start.s + along, lateral: (point.x - x) * start.dz - (point.z - z) * start.dx };
    }
    return best;
  }
}

export function validateScript(script: RivalScript, line: RaceLine): void {
  if (!script.id || line.points.length < 2 || !line.stations.every((s, i) => Number.isFinite(s) && (i === 0 || s > line.stations[i - 1]))
    || script.speed.length !== line.points.length || script.offset.length !== line.points.length
    || !script.speed.every(speed => Number.isFinite(speed) && speed > 0)
    || !script.offset.every(offset => Number.isFinite(offset) && Math.abs(offset) <= 7)
    || (script.drift && (script.drift.length !== line.points.length || !script.drift.every(Number.isFinite)))
    || (script.overtakes && !script.overtakes.every(window => Number.isInteger(window.from) && Number.isInteger(window.to)
      && window.from >= 0 && window.to > window.from && window.to < line.points.length
      && Number.isFinite(window.offset) && Math.abs(window.offset) <= 6))) {
    throw new Error(`Invalid rival script ${script.id}`);
  }
}

function sample(values: readonly number[], line: RaceLine, at: Station): number {
  const ratio = clamp((at.s - line.stations[at.index]) / (line.stations[at.index + 1] - line.stations[at.index]), 0, 1);
  return values[at.index] * (1 - ratio) + values[at.index + 1] * ratio;
}

export class ScriptedRival {
  private segment = 0;
  private recover = false;
  private passUntil = 0;
  private passOffset = 0;
  private readonly history: { tick: number; station: Station }[] = [];
  decision: RivalDecision = { kind: "hold", segment: 0 };

  constructor(readonly line: RaceLine, readonly script: RivalScript, private readonly pace = 1) {
    validateScript(script, line);
  }

  command(car: PilotCar, other: PilotCar, tick: number, next: GateDef | undefined, finished: boolean, grip: number, paceScale = 1): DriveCommand {
    if (finished || car.hp <= 0) return { ...COAST, brake: 1 };
    const station = this.line.project(car.pos, Math.max(0, this.segment - 1), Math.min(this.line.points.length - 2, this.segment + 2));
    this.segment = station.index;
    const opponent = this.line.project(other.pos, Math.max(0, this.segment - 2), Math.min(this.line.points.length - 2, this.segment + 2));
    const ahead = opponent.s - station.s;
    // Allow ordinary road gradients. A car on a separate deck cannot block this lane.
    const sameLevel = Math.abs((car.airY ?? 0) - (other.airY ?? 0)) <= 1.8 + Math.min(Math.abs(ahead) * 0.16, 2);
    this.history.push({ tick, station: opponent });
    if (this.history.length > 90) this.history.shift();
    const speed = car.vel.length();
    const look = this.line.at(station.s + clamp(3 + 0.30 * speed, 4, 12));
    let offset = sample(this.script.offset, this.line, look);
    const history = this.history[this.history.length - 16];
    if (sameLevel && this.script.role === "chase" && history && opponent.s > station.s && other.speed > 5
      && Math.abs(history.station.lateral) < 7 && Math.abs(history.station.s - station.s) < 18) {
      offset = history.station.lateral * 0.7 + offset * 0.3;
    }
    const bodyLength = car.trafficFootprint.halfLength + other.trafficFootprint.halfLength;
    const sameLane = sameLevel && Math.abs(opponent.lateral - station.lateral) < 2.8;
    const pass = this.script.overtakes?.find(({ from, to }) => station.s > this.line.stations[from] && station.s < this.line.stations[to]);
    const passClear = sameLevel && pass && Math.abs(opponent.lateral - pass.offset) > 3.2 && ahead > bodyLength && ahead < 20
      && this.line.stations[pass.to] - station.s > Math.max(12, ahead + bodyLength + 5);
    if (passClear && station.s >= this.passUntil) {
      this.passUntil = this.line.stations[pass.to];
      this.passOffset = pass.offset;
    }
    const passing = station.s < this.passUntil;
    if (passing) {
      const rejoin = clamp((this.passUntil - look.s) / 8, 0, 1);
      const clearToMerge = ahead < -bodyLength - 2 || ahead > bodyLength + 5;
      offset = clearToMerge ? offset * (1 - rejoin) + this.passOffset * rejoin : this.passOffset;
    }
    const gap = ahead - bodyLength;
    const gateDistance = next ? (car.pos.x - next.center.x) * next.forwardXZ.x + (car.pos.z - next.center.z) * next.forwardXZ.z : -Infinity;
    const gateStation = next ? this.line.project(next.center).s : station.s;
    const stopBeforeGate = gateDistance > 3 && gateStation < station.s - 2;
    const offLine = Math.abs(station.lateral) > 8.5;
    this.recover = stopBeforeGate || offLine || (this.recover && gateDistance > -5 && station.s > gateStation - 12);
    const recovery = this.line.at(Math.min(gateStation - 7, station.s + 8));
    const aim = this.recover ? recovery : { x: look.x + offset * look.dz, z: look.z - offset * look.dx };
    const drift = !this.recover && this.script.drift ? sample(this.script.drift, this.line, station) : 0;
    const aimHeading = Math.atan2(aim.x - car.pos.x, aim.z - car.pos.z);
    const steer = -clamp(angle(aimHeading + drift - car.heading) * 2.35, -1, 1);
    const pace = this.pace * paceScale;
    let target = sample(this.script.speed, this.line, station) * pace;
    const braking = car.spec.brake * grip * 0.5;
    for (let i = station.index + 1; i < Math.min(this.script.speed.length, station.index + 4); i++) {
      const cornerSpeed = this.script.speed[i] * pace;
      target = Math.min(target, Math.sqrt(cornerSpeed ** 2 + 2 * braking * (this.line.stations[i] - station.s)));
    }
    if (this.recover) target = 6;
    if (this.recover && gateDistance > 1 && Math.abs(angle(aimHeading - car.heading)) > Math.PI * 0.62) {
      this.decision = { kind: "recover", segment: station.index };
      const reverseHeading = angle(aimHeading + Math.PI - car.heading);
      return { ...COAST, steer: clamp(reverseHeading * 1.8, -1, 1),
        reverse: car.speed > -4 ? 0.65 : 0 };
    }
    const threatens = sameLane && ahead > 0 && ahead < 30 && (!passing || Math.abs(station.lateral - offset) > 1.5);
    if (threatens) {
      const frontSpeed = Math.max(0, other.vel.x * station.dx + other.vel.z * station.dz);
      const reserve = this.script.role === "chase" ? bodyLength : 2;
      target = Math.min(target, gap <= reserve
        ? Math.max(0, frontSpeed + (gap - reserve) * 2)
        : Math.sqrt(frontSpeed ** 2 + 2 * braking * (gap - reserve)));
    }
    if (!next) target = 0;
    this.decision = { kind: threatens ? "brake" : this.recover ? "recover" : passing ? "pass" : "line", segment: station.index };
    return { ...COAST, steer, throttle: clamp(0.35 + (target - speed) * 0.40, 0, 1),
      brake: clamp((speed - target - 0.6) * 0.28, 0, 1), handbrake: Math.abs(drift) > 0.12 && speed > 7 };
  }
}
