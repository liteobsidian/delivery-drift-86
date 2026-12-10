const HANDBRAKE_GRIP = 0.16;
const GRIP_RECOVERY_SECONDS = 0.18;

export function handbrakeGrip(previous: number, held: boolean, dt: number): number {
  if (held) return HANDBRAKE_GRIP;
  return Math.min(1, previous + (1 - HANDBRAKE_GRIP) * dt / GRIP_RECOVERY_SECONDS);
}

// Between about 35° and 65° the tires progressively saturate in a forward slide.
export function driftSaturation(forwardSpeed: number, lateralSpeed: number): number {
  if (forwardSpeed <= 0) return 0;
  const slipRatio = Math.abs(lateralSpeed) / Math.max(2, forwardSpeed);
  const t = Math.max(0, Math.min(1, (slipRatio - 0.7) / 1.45));
  return t * t * (3 - 2 * t);
}
