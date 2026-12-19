// Angles from the nose, eye height in car heights, distance in turntable radii.
// Positive lead gives the hood more room, negative lead favours the cargo end.
const shots = {
  cars:       { yaw: 42, eye: .94, range: 3.32, lead: 0 },
  engine:     { yaw: 36, eye: 1.27, range: 3.4, lead: .045 },
  tires:      { yaw: 61, eye: .62, range: 3.15, lead: .03 },
  suspension: { yaw: 49, eye: .74, range: 3.23, lead: -.015 },
  mounts:     { yaw: 64, eye: 1.16, range: 3.34, lead: -.04 },
  body:       { yaw: 44, eye: 1.02, range: 3.38, lead: 0 },
  appearance: { yaw: 55, eye: .89, range: 3.24, lead: 0 },
  rims:       { yaw: 69, eye: .54, range: 3.1, lead: .025 },
};

export type InspectionPart = keyof typeof shots;

// Fit a cylinder enclosing every turn of the car. Lock the lens at the closest
// shot so the car doesn't shrink and grow as the player turns it broadside.
export function inspectionFocalLength(width: number, height: number, radius: number, carHeight: number): number {
  const near = shots.rims.range;
  return Math.min(.44 * width * Math.sqrt(near * near - 1), .9 * height * (near - 1) * radius / carHeight);
}

export class InspectionMotion {
  readonly view = { ...shots.cars };
  private readonly from = { ...shots.cars };
  private part?: InspectionPart;
  private elapsed = 0;
  private duration = 0;
  private speed = 0;

  moving(part: InspectionPart): boolean {
    return this.part !== part || this.duration > 0 || this.speed !== 0;
  }

  stop(): void {
    this.duration = this.speed = 0;
  }

  release(radiansPerSecond: number): void {
    this.stop();
    if (Math.abs(radiansPerSecond) > .15) this.speed = Math.max(-3.6, Math.min(3.6, radiansPerSecond));
  }

  // Return only the turntable's travel. Camera moves never change the user's heading.
  advance(part: InspectionPart, dt: number, animate: boolean): number {
    if (!animate) {
      this.stop();
      this.part = part;
      return 0;
    }
    const target = shots[part];
    if (this.part !== part) {
      const entering = !this.part;
      this.part = part;
      this.speed = this.elapsed = 0;
      if (entering) {
        Object.assign(this.view, target);
        this.view.yaw += target.yaw > 52 ? -14 : 14;
        this.view.eye += .18;
        this.view.range += .46;
        this.view.lead = 0;
      }
      Object.assign(this.from, this.view);
      this.duration = entering ? .74 : .34 + .007 * Math.abs(target.yaw - this.from.yaw);
    }
    if (this.duration > 0) {
      this.elapsed += dt;
      const t = Math.min(1, this.elapsed / this.duration);
      // The arc leads slightly. The dolly settles last, with zero terminal velocity.
      const arc = t * t * (6 - 8 * t + 3 * t * t);
      const dolly = t * t * (3 - 2 * t);
      this.view.yaw = this.from.yaw + (target.yaw - this.from.yaw) * arc;
      this.view.eye = this.from.eye + (target.eye - this.from.eye) * arc;
      this.view.lead = this.from.lead + (target.lead - this.from.lead) * arc;
      this.view.range = this.from.range + (target.range - this.from.range) * dolly;
      if (t === 1) this.duration = 0;
    }
    if (!this.speed) return 0;
    // Integrate exponential drag over the rendered interval, including capped frames.
    const initial = this.speed;
    this.speed *= Math.exp(-8 * dt);
    if (Math.abs(this.speed) < .012) this.speed = 0;
    return (initial - this.speed) / 8;
  }
}
