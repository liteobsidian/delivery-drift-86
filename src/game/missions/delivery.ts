import type { AttemptFrame, AttemptMetrics, DeliveryBay, DeliveryRules, RoadPosition } from "./types";

export const TICKS_PER_SECOND = 60;
export const DELIVERY_STOP_SPEED = 1;

export function isInDeliveryBay(position: RoadPosition, bay: DeliveryBay): boolean {
  return position.layerId === bay.layerId
    && (bay.edgeId === undefined || position.edgeId === bay.edgeId)
    && Math.hypot(position.x - bay.x, position.z - bay.z) <= bay.radius;
}

export interface DeliveryState {
  stopIndex: number;
  holdTicks: number;
  gates: Set<string>;
}

export interface DeliveryEvaluation {
  status: "completed" | "failed";
  reason: "delivered" | "cargo-integrity" | "item-integrity";
  metrics: AttemptMetrics;
}

export function cargoIntegrity(cargo: AttemptFrame["cargo"], rules: DeliveryRules): number {
  let total = 0;
  let weighted = 0;
  for (const item of rules.items) {
    if (item.value <= 0) continue;
    total += item.value;
    weighted += item.value * Math.min(1, Math.max(0, cargo?.[item.id] ?? 0));
  }
  return total > 0 ? weighted / total : 0;
}

export function activeDeliveryStops(rules: DeliveryRules, gates?: ReadonlySet<string>) {
  const alternate = rules.routeStops;
  return alternate && gates?.has(alternate.selectorGate) ? alternate.stops : rules.stops;
}

export function evaluateDelivery(state: DeliveryState, frame: AttemptFrame, rules: DeliveryRules): DeliveryEvaluation | undefined {
  for (const gate of frame.gates ?? []) state.gates.add(gate);
  const stops = activeDeliveryStops(rules, state.gates);
  const stop = stops[state.stopIndex];
  if (!stop) return;
  const { position, speed } = frame;
  const { bay } = stop;
  const inBay = isInDeliveryBay(position, bay) && (stop.requiredGates ?? []).every(gate => state.gates.has(gate));
  state.holdTicks = inBay && Math.abs(speed) <= DELIVERY_STOP_SPEED ? state.holdTicks + 1 : 0;
  if (state.holdTicks < Math.ceil(stop.holdSeconds * TICKS_PER_SECOND)) return;

  const integrity = cargoIntegrity(frame.cargo, rules);
  const metrics = {
    cargoIntegrity: integrity,
    completedStops: stops.slice(0, state.stopIndex).map(({ id }) => id),
  };
  if (integrity < rules.minimumCargo) return { status: "failed", reason: "cargo-integrity", metrics };
  const rejected = rules.items.find((item) => item.required && (frame.cargo?.[item.id] ?? 0) < item.minimum);
  if (rejected) return {
    status: "failed", reason: "item-integrity",
    metrics: { ...metrics, rejectedItem: rejected.id, rejectedIntegrity: frame.cargo?.[rejected.id] ?? 0 },
  };

  state.stopIndex++;
  state.holdTicks = 0;
  if (state.stopIndex === stops.length) return {
    status: "completed", reason: "delivered",
    metrics: { ...metrics, completedStops: [...metrics.completedStops, stop.id] },
  };
}
