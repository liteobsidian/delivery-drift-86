import type { CityPoint } from "./map-layouts";

export const PRACTICE_LIMIT = 20;
export const PRACTICE_MIN_SECONDS = 0.6;

const GATE_HALF_WIDTH = 6;

type PracticePhase = "approach" | "hold" | "exit";
type PracticeOutcome = "passed" | "short-drift" | "unclean" | "missed-middle";
interface PracticeFrame { dt: number; controlled: boolean; clean: boolean }
interface Gate extends CityPoint { dx: number; dz: number }

function gateAt(line: readonly CityPoint[], index: number): Gate {
  const before = line[Math.max(0, index - 1)];
  const after = line[Math.min(line.length - 1, index + 1)];
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  const length = Math.hypot(dx, dz);
  if (length === 0) throw new Error("A drift practice gate needs a direction");
  return { ...line[index], dx: dx / length, dz: dz / length };
}

function crossingFraction(gate: Gate, from: CityPoint, to: CityPoint): number | null {
  const start = (from.x - gate.x) * gate.dx + (from.z - gate.z) * gate.dz;
  const end = (to.x - gate.x) * gate.dx + (to.z - gate.z) * gate.dz;
  if (start >= 0 || end < 0) return null;
  const fraction = -start / (end - start);
  const across = (from.x + (to.x - from.x) * fraction - gate.x) * gate.dz
    - (from.z + (to.z - from.z) * fraction - gate.z) * gate.dx;
  return Math.abs(across) <= GATE_HALF_WIDTH ? fraction : null;
}

export class DriftPractice {
  private readonly entryGate: Gate;
  private readonly middleGate: Gate;
  private readonly exitGate: Gate;
  private currentPhase: PracticePhase = "approach";
  private controlledTime = 0;
  private passedMiddle = false;
  private finished = false;

  constructor(line: readonly CityPoint[]) {
    if (line.length < 3) throw new Error("Drift practice needs an entry, a midpoint, and an exit");
    this.entryGate = gateAt(line, 0);
    this.middleGate = gateAt(line, Math.floor(line.length / 2));
    this.exitGate = gateAt(line, line.length - 1);
  }

  get phase(): PracticePhase { return this.currentPhase; }
  get driftSeconds(): number { return this.controlledTime; }

  update(from: CityPoint, to: CityPoint, frame: PracticeFrame): PracticeOutcome | null {
    if (this.finished) return null;

    let start = 0;
    if (this.currentPhase === "approach") {
      const entry = crossingFraction(this.entryGate, from, to);
      if (entry === null) return null;
      start = entry;
      this.currentPhase = "hold";
    }

    if (!frame.clean) {
      this.finished = true;
      return "unclean";
    }

    const exit = crossingFraction(this.exitGate, from, to);
    const crossedExit = exit !== null && exit >= start;
    const end = crossedExit ? exit : 1;
    const middle = crossingFraction(this.middleGate, from, to);
    if (middle !== null && middle >= start && middle <= end) this.passedMiddle = true;
    if (frame.controlled) this.controlledTime += frame.dt * (end - start);

    const hasDrift = this.controlledTime + 1e-9 >= PRACTICE_MIN_SECONDS;
    if (this.passedMiddle && hasDrift) this.currentPhase = "exit";
    if (!crossedExit) return null;

    this.finished = true;
    if (!this.passedMiddle) return "missed-middle";
    return hasDrift ? "passed" : "short-drift";
  }
}
