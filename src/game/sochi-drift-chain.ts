import { SOCHI_DRIFT } from "./final-chapters";
import type { CityPoint } from "./map-layouts";

export const SOCHI_ARC_MIN_SECONDS = 0.4;
export const SOCHI_TRANSITION_SECONDS = 6;
const GATE_HALF_WIDTH = 5;
const TIME_EPSILON = 1e-9;

export interface SochiDriftGate extends CityPoint {
  dx: number;
  dz: number;
  halfWidth: number;
}

function routeGate(index: number): SochiDriftGate {
  const { line } = SOCHI_DRIFT;
  const dx = line[index + 1].x - line[index - 1].x;
  const dz = line[index + 1].z - line[index - 1].z;
  const length = Math.hypot(dx, dz);
  return { ...line[index], dx: dx / length, dz: dz / length, halfWidth: GATE_HALF_WIDTH };
}

function routeArc(entry: number, apex: number, exit: number) {
  return {
    line: SOCHI_DRIFT.line.slice(entry, exit + 1),
    entry: routeGate(entry),
    apex: routeGate(apex),
    exit: routeGate(exit),
  };
}

// The entry, center, and exit of each rounded bend in the marked switchback line.
export const SOCHI_DRIFT_ARCS = [routeArc(1, 5, 9), routeArc(10, 14, 18)] as const;
const gates = SOCHI_DRIFT_ARCS.flatMap(({ entry, apex, exit }) => [entry, apex, exit]);
const FIRST_EXIT = 2;
const SECOND_ENTRY = 3;
const SECOND_EXIT = 5;

type SochiDriftPhase = "approach" | "arc" | "transition" | "failed" | "passed";
type SochiDriftFault = "hit" | "off-road";
export type SochiDriftFailure = SochiDriftFault | "missed-gate" | "short-drift" | "transition-timeout";

interface SochiDriftFrame {
  dt: number;
  controlled: boolean;
  fault?: SochiDriftFault;
}

export interface SochiDriftSnapshot {
  phase: SochiDriftPhase;
  arc: 1 | 2;
  driftSeconds: number;
  completedArcs: number;
  transitionLeft: number;
  failure: SochiDriftFailure | null;
}

function forwardCrossing(gate: SochiDriftGate, from: CityPoint, to: CityPoint) {
  const start = (from.x - gate.x) * gate.dx + (from.z - gate.z) * gate.dz;
  const end = (to.x - gate.x) * gate.dx + (to.z - gate.z) * gate.dz;
  if (start >= 0 || end < 0) return null;

  const fraction = -start / (end - start);
  const across = (from.x + (to.x - from.x) * fraction - gate.x) * gate.dz
    - (from.z + (to.z - from.z) * fraction - gate.z) * gate.dx;
  return { fraction, withinGate: Math.abs(across) <= gate.halfWidth };
}

export class SochiDriftChain {
  private nextGate = 0;
  private driftSeconds = 0;
  private transitionLeft = 0;
  private failure: SochiDriftFailure | null = null;

  private get phase(): SochiDriftPhase {
    if (this.failure) return "failed";
    if (this.nextGate === 0) return "approach";
    if (this.nextGate === SECOND_ENTRY) return "transition";
    return this.nextGate === gates.length ? "passed" : "arc";
  }

  snapshot(): SochiDriftSnapshot {
    return {
      phase: this.phase,
      arc: this.nextGate < SECOND_ENTRY ? 1 : 2,
      driftSeconds: this.driftSeconds,
      completedArcs: this.nextGate === gates.length ? 2 : this.nextGate >= SECOND_ENTRY ? 1 : 0,
      transitionLeft: Math.max(0, this.transitionLeft),
      failure: this.failure,
    };
  }

  private prematureCrossing(from: CityPoint, to: CityPoint, after: number, before: number): number | null {
    const reverse = forwardCrossing(gates[this.nextGate - 1], to, from);
    const backwards = reverse?.withinGate ? 1 - reverse.fraction : null;
    if (backwards !== null && backwards >= after && backwards < before) return backwards;

    if (this.nextGate !== FIRST_EXIT - 1 && this.nextGate !== SECOND_EXIT - 1) return null;
    const exit = forwardCrossing(gates[this.nextGate + 1], from, to);
    return exit?.withinGate && exit.fraction >= after && exit.fraction < before ? exit.fraction : null;
  }

  update(from: CityPoint, to: CityPoint, frame: SochiDriftFrame): void {
    if (this.phase === "passed") return;
    let start = 0;
    if (this.phase === "approach" || this.phase === "failed") {
      const entry = forwardCrossing(gates[0], from, to);
      if (!entry?.withinGate) return;
      this.nextGate = 1;
      this.driftSeconds = 0;
      this.transitionLeft = 0;
      this.failure = null;
      start = entry.fraction;
    }

    if (frame.fault) {
      this.failure = frame.fault;
      return;
    }

    // Divide the step at each crossing so only time inside the active sector is credited.
    while (this.nextGate < gates.length) {
      const candidate = forwardCrossing(gates[this.nextGate], from, to);
      const crossing = candidate && candidate.fraction >= start ? candidate : null;
      const premature = this.prematureCrossing(from, to, start, crossing?.fraction ?? Infinity);
      const end = premature ?? crossing?.fraction ?? 1;
      const elapsed = frame.dt * (end - start);
      if (this.nextGate === SECOND_ENTRY) {
        this.transitionLeft -= elapsed;
        if (this.transitionLeft < -TIME_EPSILON || (!crossing && this.transitionLeft <= TIME_EPSILON)) {
          this.transitionLeft = 0;
          this.failure = "transition-timeout";
          return;
        }
      } else if (frame.controlled) {
        this.driftSeconds += elapsed;
      }

      if (premature !== null || crossing?.withinGate === false) {
        this.failure = "missed-gate";
        return;
      }
      if (!crossing) return;
      if ((this.nextGate === FIRST_EXIT || this.nextGate === SECOND_EXIT)
        && this.driftSeconds + TIME_EPSILON < SOCHI_ARC_MIN_SECONDS) {
        this.failure = "short-drift";
        return;
      }

      if (this.nextGate === FIRST_EXIT) this.transitionLeft = SOCHI_TRANSITION_SECONDS;
      if (this.nextGate === SECOND_ENTRY) {
        this.transitionLeft = 0;
        this.driftSeconds = 0;
      }
      this.nextGate++;
      start = end;
    }
  }
}
