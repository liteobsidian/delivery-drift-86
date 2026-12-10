import type { CityPoint } from "./map-layouts";

export const PRACTICE_LIMIT = 20;
export const PRACTICE_MIN_SECONDS = 0.6;

const GATE_HALF_WIDTH = 6;

export type PracticePhase = "approach" | "hold" | "exit";
export type PracticeOutcome = "passed" | "short-drift" | "unclean" | "missed-middle" | "no-transition" | "lead-gap";
type PracticeFault = "contact" | "off-road" | "flight";
type PracticeStep = "done" | "retry" | "waiting";
const PRACTICE_STEPS = ["approach", "hold", "exit"] as const;
const TIMEOUT_HINT: Record<PracticePhase, string> = {
  approach: "Время вышло на входе. Разгонись до голубой линии перед дугой.",
  hold: "Время вышло в дуге. Держи руль и ручник и следуй по розовым штрихам.",
  exit: "Занос уже набран. Отпусти ручник, выпрями машину и пересеки жёлтую линию.",
};
const FAULT_HINT: Record<PracticeFault, string> = {
  contact: "Касание прервало попытку. Оставь место между машиной и обочиной.",
  "off-road": "Выезд с дороги. Начни занос ближе к центру полосы.",
  flight: "Машина оторвалась от дороги. Сбавь скорость перед дугой.",
};

export function describePracticeAttempt(
  phase: PracticePhase,
  outcome: PracticeOutcome | "timeout",
  fault: PracticeFault = "contact",
): { message: string; steps: PracticeStep[] } {
  const hints = {
    unclean: FAULT_HINT[fault],
    "short-drift": "Нужно 0,6 с чистого заноса. Удерживай руль и ручник чуть дольше в дуге.",
    "no-transition": "На прямой отпусти ручник, затем наведи машину в противоположную дугу.",
    "lead-gap": "Оставь между машинами 5–15 м и заходи в поворот следом за Тимуром.",
    "missed-middle": "Пропущена середина дуги. Следуй по розовым штрихам до жёлтой линии.",
    passed: "Чистый занос и выход через жёлтую линию.",
    timeout: TIMEOUT_HINT[phase],
  };
  const reached = PRACTICE_STEPS.indexOf(phase);
  return {
    message: hints[outcome],
    steps: PRACTICE_STEPS.map((_, index) =>
      outcome === "passed" || index < reached ? "done" : index === reached ? "retry" : "waiting"),
  };
}

interface PracticeFrame {
  dt: number;
  controlled: boolean;
  clean: boolean;
  direction?: number;
  following?: boolean;
}
interface PracticeOptions {
  minimumSeconds?: number;
  oppositeDirections?: boolean;
  followLead?: boolean;
}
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
  private directionMask = 0;
  private passedMiddle = false;
  private finished = false;

  constructor(line: readonly CityPoint[], private readonly options: PracticeOptions = {}) {
    if (line.length < 3) throw new Error("Drift practice needs an entry, a midpoint, and an exit");
    this.entryGate = gateAt(line, 0);
    this.middleGate = gateAt(line, Math.floor(line.length / 2));
    this.exitGate = gateAt(line, line.length - 1);
  }

  get phase(): PracticePhase { return this.currentPhase; }
  get driftSeconds(): number { return this.controlledTime; }
  get minimumSeconds(): number { return this.options.minimumSeconds ?? PRACTICE_MIN_SECONDS; }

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
    if (this.options.followLead ? frame.following : frame.controlled) {
      this.controlledTime += frame.dt * (end - start);
      if (frame.direction) this.directionMask |= frame.direction > 0 ? 1 : 2;
    }

    const hasDrift = this.controlledTime + 1e-9 >= this.minimumSeconds;
    if (this.passedMiddle && hasDrift) this.currentPhase = "exit";
    if (!crossedExit) return null;

    this.finished = true;
    if (!this.passedMiddle) return "missed-middle";
    if (this.options.followLead && !hasDrift) return "lead-gap";
    if (this.options.oppositeDirections && this.directionMask !== 3) return "no-transition";
    return hasDrift ? "passed" : "short-drift";
  }
}
