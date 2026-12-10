import { activeDeliveryStops, cargoIntegrity, evaluateDelivery, TICKS_PER_SECOND, type DeliveryState } from "./delivery";
import { beginShowZone, stepShowZone, type ShowTracker } from "./show-tips";
import type { AttemptFrame, AttemptMetrics, AttemptOutcome, AttemptPhase, AttemptStatus, DeliverySectorRecord, OptionalDeliverySector, RunPlan, VehicleState, Violation } from "./types";

export interface AttemptState {
  readonly plan: RunPlan;
  readonly attemptId: string;
  readonly initialVehicle: VehicleState;
  phase: AttemptPhase;
  elapsedTicks: number;
  delivery?: DeliveryState;
  shows: ShowTracker[];
  violations: Violation[];
  outcome?: AttemptOutcome;
  optionalSector?: { entrance: number; broken: boolean; record?: DeliverySectorRecord; finished?: boolean };
}

function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}

export function beginAttempt(plan: RunPlan, attemptId: string, initialVehicle: VehicleState): AttemptState {
  return {
    plan: freezeSnapshot(structuredClone(plan)), attemptId, initialVehicle: freezeSnapshot({ ...initialVehicle }),
    phase: "countdown", elapsedTicks: 0,
    delivery: plan.family === "delivery" ? { stopIndex: 0, holdTicks: 0, gates: new Set<string>() } : undefined,
    shows: plan.family === "delivery" ? plan.rules.showZones.map(beginShowZone) : [],
    violations: [],
  };
}

export function startAttempt(state: AttemptState): void {
  if (state.phase === "countdown") state.phase = "running";
}

export function pauseAttempt(state: AttemptState): void {
  if (state.phase === "running") state.phase = "paused";
}

export function resumeAttempt(state: AttemptState): void {
  if (state.phase === "paused") state.phase = "running";
}

export function abandonAttempt(state: AttemptState): void {
  if (state.phase === "countdown" || state.phase === "running" || state.phase === "paused") state.phase = "abandoned";
}

export function confirmAttempt(state: AttemptState): void {
  if (state.phase === "settling") state.phase = "result";
}

export function showQuality(state: Pick<AttemptState, "shows">): number {
  return state.shows.length ? state.shows.reduce((sum, show) => sum + show.result.quality, 0) / state.shows.length : 0;
}

function trackOptionalSector(state: AttemptState, frame: AttemptFrame, sector: OptionalDeliverySector, integrity: number): void {
  if (!state.delivery?.stopIndex) return;
  const crossing = (id: string) => frame.gateCrossings?.find(gate => gate.gateId === id);
  const eventTick = (id: string) => state.elapsedTicks - 1 + (crossing(id)?.fraction ?? 1);
  if (!state.optionalSector && frame.gates?.includes(sector.entryGate)) {
    state.optionalSector = { entrance: eventTick(sector.entryGate), broken: false };
  }
  const tracking = state.optionalSector;
  if (!tracking || tracking.finished) return;
  tracking.broken ||= !frame.optionalSectorSupported || !!frame.violations?.length;
  if (!frame.gates?.includes(sector.exitGate)) return;
  tracking.finished = true;
  const elapsedTicks = eventTick(sector.exitGate) - tracking.entrance;
  if (!tracking.broken && elapsedTicks <= sector.timeLimit * TICKS_PER_SECOND && integrity >= sector.minimumCargo) {
    tracking.record = { id: sector.id, title: sector.title, elapsedTicks, cargoIntegrity: integrity };
  }
}

export function stepAttempt(state: AttemptState, frame: AttemptFrame): AttemptOutcome | undefined {
  if (state.phase !== "running") return;
  const { plan } = state;
  state.elapsedTicks++;
  for (const violation of frame.violations ?? []) state.violations.push({ ...violation });
  const deliveryMetrics: AttemptMetrics = plan.family === "delivery"
    ? { cargoIntegrity: cargoIntegrity(frame.cargo, plan.rules), completedStops: activeDeliveryStops(plan.rules, state.delivery?.gates).slice(0, state.delivery?.stopIndex ?? 0).map(({ id }) => id) }
    : {};
  const finish = (status: AttemptStatus, reason: string, metrics: AttemptMetrics, elapsedTicks = state.elapsedTicks): AttemptOutcome => {
    state.phase = "settling";
    state.outcome = freezeSnapshot(structuredClone({
      attemptId: state.attemptId, status, reason, elapsedTicks, vehicle: frame.vehicle, violations: state.violations,
      metrics: { ...metrics, ...(plan.family === "delivery" ? { showQuality: showQuality(state), showPasses: state.shows.map((show) => show.result) } : {}) },
    }));
    return state.outcome;
  };
  if ((plan.family === "delivery" || !frame.deferCompetitionFailure) && (frame.flooded || frame.vehicle.hp <= 0)) return finish("failed", frame.flooded ? "flooded" : "destroyed", deliveryMetrics);
  const limit = plan.rules.timeLimit * TICKS_PER_SECOND;
  if (plan.family !== "delivery" && frame.judge && frame.judge.eventTick <= limit) {
    return finish(frame.judge.status, frame.judge.reason, frame.judge.metrics, frame.judge.eventTick);
  }
  if (state.elapsedTicks > limit) return finish("failed", "timeout", deliveryMetrics, limit);
  if (plan.family === "delivery" && state.delivery) {
    const violation = frame.violations?.find((event) => event.kind !== "penalty");
    if (frame.show || violation) {
      const sample = frame.show ?? { ...frame.position, slipAngle: 0, supported: false, controlled: false };
      const fault = violation?.kind;
      for (const [index, zone] of plan.rules.showZones.entries()) {
        stepShowZone(state.shows[index], { ...sample, gates: sample.gates ?? frame.gates, violation: fault === "penalty" ? undefined : fault }, zone);
      }
    }
    if (plan.rules.optionalSector) trackOptionalSector(state, frame, plan.rules.optionalSector, deliveryMetrics.cargoIntegrity ?? 0);
    const result = evaluateDelivery(state.delivery, frame, plan.rules);
    if (result) return finish(result.status, result.reason, {
      ...result.metrics, ...(state.optionalSector?.record ? { optionalSector: state.optionalSector.record } : {}),
    });
  }
  if (state.elapsedTicks >= limit) return finish("failed", "timeout", deliveryMetrics);
}
