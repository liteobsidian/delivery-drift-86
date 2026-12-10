export interface GatePoint { x: number; y: number; z: number }
export interface RoadSupport { height: number; layerId: number; edgeId: string }
export interface GateDef {
  id: string;
  center: GatePoint;
  forwardXZ: { x: number; z: number };
  halfWidth: number;
  heightBand: readonly [min: number, max: number];
  allowedEdges: readonly string[];
  layerId: number;
  successors: readonly string[];
  probe?: "center" | "nose";
  gear?: "reverse";
}

export interface GateMotionSegment {
  tick: number;
  kind: "drive" | "respawn" | "placement" | "correction";
  gear?: "reverse" | "forward";
  supportAt(point: GatePoint, allowedEdges: readonly string[]): RoadSupport | null;
}

export interface GateCrossing { gateId: string; fraction: number; point: GatePoint; tick: number }
export interface GateProbes { center: GatePoint; nose: GatePoint }

export function validGate(gate: GateDef): boolean {
  const { center, forwardXZ, halfWidth, heightBand } = gate;
  return !!gate.id && [center.x, center.y, center.z, halfWidth, ...heightBand].every(Number.isFinite)
    && Math.abs(Math.hypot(forwardXZ.x, forwardXZ.z) - 1) < 1e-6
    && halfWidth > 0 && heightBand[0] <= heightBand[1] && gate.allowedEdges.length > 0;
}

export function crossGate(gate: GateDef, from: GatePoint, to: GatePoint, motion: GateMotionSegment): GateCrossing | null {
  if (motion.kind !== "drive" || gate.gear && gate.gear !== motion.gear || !validGate(gate)) return null;
  const { center, forwardXZ: fwd, heightBand } = gate;
  const d0 = (from.x - center.x) * fwd.x + (from.z - center.z) * fwd.z;
  const d1 = (to.x - center.x) * fwd.x + (to.z - center.z) * fwd.z;
  if (!(d0 < 0 && d1 >= 0)) return null;
  const fraction = -d0 / (d1 - d0);
  const point = {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  };
  if (!(Math.abs((point.x - center.x) * fwd.z - (point.z - center.z) * fwd.x) <= gate.halfWidth
    && point.y >= heightBand[0] && point.y <= heightBand[1])) return null;
  const support = motion.supportAt(point, gate.allowedEdges);
  if (!support || support.layerId !== gate.layerId || !gate.allowedEdges.includes(support.edgeId)
    || Math.abs(point.y - support.height) > 0.6) return null;
  return { gateId: gate.id, fraction, point, tick: motion.tick };
}

export class GateProgress {
  private expected: Set<string>;

  constructor(private readonly gates: readonly GateDef[], firstGates: readonly string[]) {
    const ids = new Set(gates.map(gate => gate.id));
    if (ids.size !== gates.length || firstGates.length === 0 || !firstGates.every(id => ids.has(id))
      || gates.some(gate => !validGate(gate) || !gate.successors.every(id => ids.has(id)))) {
      throw new Error("Invalid directed gate graph");
    }
    this.expected = new Set(firstGates);
  }

  get complete(): boolean { return this.expected.size === 0; }
  get nextGateIds(): readonly string[] { return [...this.expected]; }

  advance(from: GateProbes, to: GateProbes, motion: GateMotionSegment): GateCrossing[] {
    const crossed = this.gates.flatMap(gate => {
      const probe = gate.probe ?? "center";
      const result = crossGate(gate, from[probe], to[probe], motion);
      return result ? [{ gate, result }] : [];
    }).sort((a, b) => a.result.fraction - b.result.fraction);
    const accepted: GateCrossing[] = [];
    for (const { gate, result } of crossed) {
      if (!this.expected.has(gate.id)) continue;
      this.expected = new Set(gate.successors);
      accepted.push(result);
    }
    return accepted;
  }
}
