import { scaleMoney } from "./economy";
const MIN_SLIDE_RATIO = Math.tan(Math.PI / 15);
const DRIFT_LINK_SECONDS = 0.18;

// Drift rewards accrue only during a controlled, grounded powerslide.
export function isControlledDrift(
  handbrake: boolean,
  steer: number,
  lateral: number,
  forward: number,
  grounded: boolean,
) {
  return (
    grounded &&
    handbrake &&
    Math.abs(steer) >= 0.1 &&
    forward > 3 &&
    lateral >= 1.5 &&
    lateral >= forward * MIN_SLIDE_RATIO
  );
}

/** A Drift Trial combo can carry through a short handbrake release while still sliding. */
export function driftLinkTime(
  remaining: number,
  controlled: boolean,
  handbrake: boolean,
  lateral: number,
  forward: number,
  clean: boolean,
  dt: number,
): number {
  if (!clean || forward <= 8 || lateral <= 5 || lateral < forward * MIN_SLIDE_RATIO) return 0;
  if (controlled) return DRIFT_LINK_SECONDS;
  return handbrake ? 0 : Math.max(0, remaining - dt);
}

export function driftTip(seconds: number) {
  return scaleMoney(seconds * 35);
}
