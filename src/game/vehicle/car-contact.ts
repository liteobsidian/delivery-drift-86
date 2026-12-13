import type { Car } from "../car";
import { ContactEpisode, type ContactBody, type Position3 } from "./contacts";

function contactBody(car: Car, previous: Position3): ContactBody {
  const footprint = car.trafficFootprint;
  const x = Math.sin(car.heading), z = Math.cos(car.heading);
  const offsetX = -z * footprint.offsetX - x * footprint.offsetZ;
  const offsetZ = x * footprint.offsetX - z * footprint.offsetZ;
  return {
    previous: { x: previous.x + offsetX, y: previous.y, z: previous.z + offsetZ },
    position: { x: car.pos.x + offsetX, y: car.airY, z: car.pos.z + offsetZ },
    velocity: car.vel,
    forward: { x, z },
    halfWidth: footprint.halfWidth,
    halfLength: footprint.halfLength,
    height: footprint.height ?? 1.5,
    mass: car.spec.massFeel,
  };
}

export class CarContact {
  private readonly episode = new ContactEpisode();

  reset(): void { this.episode.reset(); }

  resolve(a: Car, b: Car, previousA: Position3, previousB: Position3) {
    const ba = contactBody(a, previousA), bb = contactBody(b, previousB);
    const ax = ba.position.x, az = ba.position.z, bx = bb.position.x, bz = bb.position.z;
    const event = this.episode.resolve(ba, bb);
    if (!event) return null;
    a.pos.x += ba.position.x - ax;
    a.pos.z += ba.position.z - az;
    b.pos.x += bb.position.x - bx;
    b.pos.z += bb.position.z - bz;
    a.alignToSimulation();
    b.alignToSimulation();
    if (event.firstImpact && event.closingSpeed > 3) {
      a.damageCar(event.closingSpeed * 0.8 / a.spec.massFeel,bx-ax,bz-az);
      b.damageCar(event.closingSpeed * 0.8 / b.spec.massFeel,ax-bx,az-bz);
    }
    return event;
  }
}
