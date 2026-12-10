export interface Position3 { x: number; y: number; z: number }
export interface ContactBody {
  previous: Position3;
  position: Position3;
  velocity: { x: number; z: number };
  forward: { x: number; z: number };
  halfWidth: number;
  halfLength: number;
  height: number;
  mass: number;
}
interface Contact {
  nx: number;
  nz: number;
  fraction: number;
  depth: number;
}

const dot = (ax: number, az: number, bx: number, bz: number) => ax * bx + az * bz;

function extent(body: ContactBody, x: number, z: number): number {
  return Math.abs(dot(x, z, body.forward.x, body.forward.z)) * body.halfLength
    + Math.abs(dot(x, z, body.forward.z, -body.forward.x)) * body.halfWidth;
}

function times(at: number, delta: number, low: number, high: number): [number, number] {
  if (Math.abs(delta) < 1e-8) return at >= low && at <= high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (low - at) / delta, b = (high - at) / delta;
  return [Math.min(a, b), Math.max(a, b)];
}

/** Time of impact for two translating oriented footprints over one fixed step. */
export function sweepContact(a: ContactBody, b: ContactBody): Contact | null {
  const x = a.previous.x - b.previous.x, z = a.previous.z - b.previous.z;
  const endX = a.position.x - b.position.x, endZ = a.position.z - b.position.z;
  const y = a.previous.y - b.previous.y;
  const [yEnter, yExit] = times(y, a.position.y - b.position.y - y, -a.height + 1e-6, b.height - 1e-6);
  let enter = -Infinity, exit = 1;
  let enteringNormal = { x: 1, z: 0 };
  let endNormal = enteringNormal, depth = Infinity;

  for (const axis of [a.forward, { x: a.forward.z, z: -a.forward.x }, b.forward, { x: b.forward.z, z: -b.forward.x }]) {
    const radius = extent(a, axis.x, axis.z) + extent(b, axis.x, axis.z);
    const start = dot(x, z, axis.x, axis.z), end = dot(endX, endZ, axis.x, axis.z);
    const [axisEnter, axisExit] = times(start, end - start, -radius, radius);
    if (axisEnter > enter) {
      enter = axisEnter;
      const sign = start >= 0 ? 1 : -1;
      enteringNormal = { x: sign * axis.x, z: sign * axis.z };
    }
    exit = Math.min(exit, axisExit);
    const overlap = radius - Math.abs(end);
    if (overlap < depth) {
      depth = overlap;
      const sign = end >= 0 ? 1 : -1;
      endNormal = { x: sign * axis.x, z: sign * axis.z };
    }
  }
  const fraction = Math.max(enter, yEnter, 0);
  if (fraction > Math.min(exit, yExit) || yEnter > 1 || yExit <= 0) return null;
  if (enter <= 0 && (!(depth > 0) || a.position.y >= b.position.y + b.height || b.position.y >= a.position.y + a.height)) return null;
  const normal = enter > 0 ? enteringNormal : endNormal;
  return { nx: normal.x, nz: normal.z, fraction, depth: enter > 0 ? 0 : depth };
}

export interface ContactEvent { fraction: number; closingSpeed: number; firstImpact: boolean }

/** Resolve both bodies and report the first impact in a continuous contact episode. */
export class ContactEpisode {
  private active = false;
  private separatedTicks = 0;

  reset(): void {
    this.active = false;
    this.separatedTicks = 0;
  }

  resolve(a: ContactBody, b: ContactBody): ContactEvent | null {
    const contact = sweepContact(a, b);
    if (!contact) {
      const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z;
      const separate = Math.hypot(dx, dz) > Math.hypot(a.halfWidth, a.halfLength) + Math.hypot(b.halfWidth, b.halfLength) + 0.1;
      if (separate || ++this.separatedTicks >= 3) this.reset();
      return null;
    }
    this.separatedTicks = 0;
    const { nx, nz, fraction, depth } = contact;
    const inverseA = 1 / a.mass, inverseB = 1 / b.mass;
    const total = inverseA + inverseB;
    const closingSpeed = Math.max(0, dot(b.velocity.x - a.velocity.x, b.velocity.z - a.velocity.z, nx, nz));
    const impulse = closingSpeed * 1.15 / total;
    const correction = (depth + 0.015) / total;
    for (const [body, sign, inverse] of [[a, 1, inverseA], [b, -1, inverseB]] as const) {
      if (fraction > 0) {
        body.position.x = body.previous.x + (body.position.x - body.previous.x) * fraction;
        body.position.z = body.previous.z + (body.position.z - body.previous.z) * fraction;
      }
      body.position.x += nx * sign * correction * inverse;
      body.position.z += nz * sign * correction * inverse;
      body.velocity.x += nx * sign * impulse * inverse;
      body.velocity.z += nz * sign * impulse * inverse;
    }
    const firstImpact = !this.active && closingSpeed > 0;
    this.active ||= firstImpact;
    return { fraction, closingSpeed, firstImpact };
  }
}
