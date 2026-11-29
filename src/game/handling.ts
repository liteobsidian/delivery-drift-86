const HANDBRAKE_GRIP = 0.16;
const GRIP_RECOVERY_SECONDS = 0.18;

export function handbrakeGrip(previous: number, held: boolean, dt: number): number {
  if (held) return HANDBRAKE_GRIP;
  return Math.min(1, previous + (1 - HANDBRAKE_GRIP) * dt / GRIP_RECOVERY_SECONDS);
}
