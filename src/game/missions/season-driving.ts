import type { Car } from "../car";
import type { InputState } from "../input";
import type { Traffic } from "../traffic";
import type { World } from "../world";
import type { GatePoint } from "./gates";
import type { TwoWayCorridor } from "./season-entry";

function wrongWayEdge(
  corridor: TwoWayCorridor, before: GatePoint, after: GatePoint, dt: number, world: World,
): string | undefined {
  const { edgeId, start, end } = corridor;
  const length = Math.hypot(end.x - start.x, end.z - start.z);
  const x = (end.x - start.x) / length, z = (end.z - start.z) / length;
  const dx = after.x - start.x, dz = after.z - start.z;
  const along = dx * x + dz * z;
  const lateral = (dx * z - dz * x) * (corridor.trafficSide === "left" ? -1 : 1);
  const advance = (after.x - before.x) * x + (after.z - before.z) * z;
  const sideStep = (after.x - before.x) * z - (after.z - before.z) * x;
  if (along < 0 || along > length || Math.abs(lateral) < 1.5 || Math.abs(advance) < 2 * dt
    || Math.abs(advance) < Math.abs(sideStep) || lateral * advance >= 0) return;
  if (world.roadSupportAt(after.x, after.z, after.y, [edgeId])?.layerId === 0) return edgeId;
}

/** Season contacts and cargo damage. No profile writes occur during physics. */
export class SeasonDriving {
  private wasInPuddle = false;

  step(
    dt: number, input: InputState, car: Car, world: World, traffic: Traffic,
    trafficVisible: (x: number, z: number) => boolean, impact: (loudness: number, shake: number) => void,
    corridor?: TwoWayCorridor,
  ) {
    const before = car.gateProbes();
    const res = car.step(dt, input, world);
    const afterMovement = car.gateProbes();
    const wrongWay = corridor && !res.airborne && !res.offRoad && !car.isFlipping
      ? wrongWayEdge(corridor, before.center, afterMovement.center, dt, world) : undefined;
    const trafficHit = traffic.update(dt, car.pos, car.vel, Math.abs(res.speed), trafficVisible, car.trafficFootprint, before.center);
    car.alignToSimulation();
    const lamp = !car.isFlipping && car.vel.lengthSq() >= 25
      ? world.knockStreetLamp(before.center.x, before.center.z, car.pos.x, car.pos.z, car.airY, dt) : null;
    const protection = car.spec.cargoProtect;
    if (trafficHit > 4) {
      car.damageCar(trafficHit * 0.8,traffic.hitDirection?.x,traffic.hitDirection?.y);
      car.damage(14 * (1 - protection * 0.5));
      impact(0.8, 0.6);
    }
    if (lamp) {
      car.vel.multiplyScalar(0.9);
      car.damageCar(1 + 4 * Math.min(1, car.vel.length() / 24),lamp.x-car.pos.x,lamp.z-car.pos.z);
      impact(.5,.3);
    }
    if (res.impact > 3) {
      car.damageCar(res.impact * 0.9);
      car.damage(res.impact * 1.15 * (1 - protection * 0.5));
      impact(Math.min(1, res.impact / 25), res.impact * 0.06);
    }
    if (res.onCobble && Math.abs(res.speed) > 4) car.damage((res.speed ** 2 * 0.0042 + Math.abs(res.speed) * 0.05) * (1 - protection) * dt);
    if (res.offRoad && Math.abs(res.speed) > 6) car.damage(Math.abs(res.speed) * 0.055 * (1 - protection * 0.6) * dt);
    if (res.inPuddle && !this.wasInPuddle && Math.abs(res.speed) > 10) car.damage(1.6 * (1 - protection));
    this.wasInPuddle = res.inPuddle;
    if (res.landing > 11) car.damage((res.landing - 11) * 1.2 * (1 - protection));
    if (res.rolled) {
      car.damageCar(20);
      car.damage(35);
    }
    const flooded = car.airY <= 0 && world.isOpenWater(car.pos.x, car.pos.z);
    if (flooded) car.damageCar(car.hp);
    return { before, afterMovement, res, trafficHit, flooded, wrongWay };
  }
}
