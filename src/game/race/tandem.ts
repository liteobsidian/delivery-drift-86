import type { GateCrossing } from "../missions/gates";

export type TandemRole = "lead" | "chase";
export type Pilot = "player" | "rival";
export interface ContactVerdict {
  tick: number;
  severity: "light" | "strong";
  initiator?: Pilot;
  reason: "rear-end" | "crossed-line" | "unexpected-brake" | "undetermined";
}
export interface ZoneEvidence {
  id: string;
  traveled: number;
  line: number;
  angle: number;
  continuity: number;
  pace: number;
  proximity: number;
  overtake: boolean;
  correction: number;
  longestCorrection: number;
  streak: number;
  longestStreak: number;
  clipping: boolean;
  direction: number;
  clean: boolean;
  highStation: number;
}
export interface PassEvidence {
  role: TandemRole;
  relaxedChase: boolean;
  offCourseSeconds: number;
  zones: ZoneEvidence[];
  complete: boolean;
  transition: boolean;
  fault?: "destroyed" | "off-course" | "spin" | "missed-gate" | "timeout" | "contact";
  contacts: ContactVerdict[];
}
export interface ScoreCard {
  role: TandemRole;
  completed: boolean;
  score: number;
  faults: string[];
  perZone: { id: string; driftSeconds: number; requiredDrift: boolean; features: Record<string, number>; faults: string[] }[];
  contacts: ContactVerdict[];
}
export interface TandemObservation {
  station: number;
  lateral: number;
  angle: number;
  speed: number;
  trackSpeed: number;
  wheelsOut: number;
  headingError: number;
  crossings: readonly GateCrossing[];
  matched?: boolean;
}
export type TandemArcs = readonly { entry: string; apex: string; exit: string; sign?: -1 | 1 }[];

export function beginPass(role: TandemRole, arcs: TandemArcs, relaxedChase = false): PassEvidence {
  return { role, relaxedChase: role === "chase" && relaxedChase, offCourseSeconds: 0, complete: false, transition: false, contacts: [], zones: arcs.map(({ entry }) => ({
    id: entry, traveled: 0, line: 0, angle: 0, continuity: 0, pace: 0, proximity: 0, overtake: false,
    correction: 0, longestCorrection: 0, streak: 0, longestStreak: 0, clipping: false, direction: 0, clean: true, highStation: -Infinity,
  })) };
}

type ChaseRules = Pick<PassEvidence, "relaxedChase">;
export const requiredDriftSeconds = (pass: ChaseRules): number => pass.relaxedChase ? 0.45 : 0.7;
export const correctionLimit = (pass: ChaseRules): number => pass.relaxedChase ? 0.65 : 0.4;
export const pursuitGap = (bodyLength: number): readonly [number, number] => [bodyLength * 0.55, bodyLength * 4];

const quality = (value: number, inner: number, outer: number) => Math.max(0, Math.min(1, (outer - Math.abs(value)) / (outer - inner)));
const crossingFraction = (sample: TandemObservation, id: string) => sample.crossings.find(crossing => crossing.gateId === id)?.fraction;

export function stepTandem(
  evidence: PassEvidence, sample: TandemObservation, leader: TandemObservation | undefined,
  arcs: TandemArcs, active: Set<string>, dt: number, bodyLength: number, opposingBodyLength: number,
): void {
  if (evidence.complete || evidence.fault) return;
  const relaxed = evidence.relaxedChase;
  evidence.offCourseSeconds = sample.wheelsOut === 4 ? evidence.offCourseSeconds + dt : 0;
  if (evidence.offCourseSeconds > (relaxed ? 0.35 : 0)) evidence.fault = "off-course";
  if (sample.speed >= 3 && Math.abs(sample.headingError) > Math.PI * 0.65) evidence.fault = "spin";
  for (const [index, arc] of arcs.entries()) {
    const entry = crossingFraction(sample, arc.entry);
    const exit = crossingFraction(sample, arc.exit);
    if (!active.has(arc.entry) && entry === undefined) continue;
    const zone = evidence.zones[index];
    active.add(arc.entry);
    if (exit !== undefined) active.delete(arc.entry);
    const elapsed = dt * Math.max(0, (exit ?? 1) - (entry ?? 0));
    const direction = Math.sign(sample.angle);
    const controlled = sample.speed >= (relaxed ? 5 : 6) && sample.trackSpeed >= 3
      && Math.abs(sample.angle) >= (relaxed ? 0.13 : 0.17)
      && Math.abs(sample.angle) <= 0.96 && sample.wheelsOut < 2 && (!arc.sign || direction === arc.sign);
    if (controlled && zone.direction === 0) zone.direction = direction;
    zone.streak = controlled ? zone.streak + elapsed : 0;
    zone.longestStreak = Math.max(zone.longestStreak, zone.streak);
    zone.correction = !controlled ? zone.correction + elapsed : 0;
    zone.longestCorrection = Math.max(zone.longestCorrection, zone.correction);
    zone.clean &&= sample.wheelsOut < 2;
    const clip = crossingFraction(sample, arc.apex);
    if (clip !== undefined) zone.clipping = Math.abs(sample.lateral) <= 5 && sample.wheelsOut < 2;
    const traveled = Math.min(Math.max(0, sample.station - zone.highStation), Math.max(0, sample.trackSpeed) * elapsed);
    zone.highStation = Math.max(zone.highStation, sample.station);
    zone.traveled += traveled;
    const gap = leader ? leader.station - sample.station - (bodyLength + opposingBodyLength) / 2 : 0;
    zone.overtake ||= Boolean(leader && leader.station + (relaxed ? bodyLength * 0.35 : 0) < sample.station);
    const ownLine = quality(sample.lateral, 1.5, 6);
    const followLine = leader?.matched ? quality(sample.lateral - leader.lateral, relaxed ? 1.5 : 1, relaxed ? 6.5 : 5) : 0;
    zone.line += traveled * (!leader ? ownLine : relaxed ? Math.max(followLine, ownLine * 0.65) : followLine);
    const followAngle = leader?.matched ? quality(sample.angle - leader.angle, relaxed ? 0.2 : 0.13, relaxed ? 0.76 : 0.60) : 0;
    zone.angle += traveled * Number(controlled) * (!leader ? 1 : relaxed ? Math.max(followAngle, 0.65) : followAngle);
    zone.continuity += traveled * Number(controlled);
    zone.pace += traveled * Number(sample.speed >= 9 && sample.speed <= 19);
    const [near, far] = relaxed ? pursuitGap(bodyLength) : [0.7 * bodyLength, 2 * bodyLength];
    const outsideGap = Math.max(0, near - gap, gap - far);
    const falloff = gap > far ? 3 * bodyLength : bodyLength;
    const distance = relaxed ? Math.max(0, 1 - outsideGap / falloff) : Number(outsideGap === 0);
    zone.proximity += traveled * Number(controlled && gap >= 0) * distance;
  }
}

export function scorePass(evidence: PassEvidence, pilot: Pilot): ScoreCard {
  const transitioned = evidence.transition && evidence.zones.length > 1
    && evidence.zones.every((zone, index, zones) => zone.direction !== 0 && (index === 0 || zone.direction !== zones[index - 1].direction));
  const perZone = evidence.zones.map(zone => {
    const normal = (sum: number) => zone.traveled > 0 ? sum / zone.traveled : 0;
    const correction = zone.longestCorrection > correctionLimit(evidence) + 1e-9;
    const requiredDrift = zone.longestStreak >= requiredDriftSeconds(evidence) - 1e-9;
    const lineWeight = zone.clean ? (evidence.role === "lead" && !zone.clipping ? 0.5 : 1)
      : (evidence.relaxedChase ? 0.75 : 0);
    const continuityWeight = correction ? (evidence.relaxedChase ? 0.65 : 0) : 1;
    return {
      id: zone.id, driftSeconds: zone.longestStreak, requiredDrift,
      features: {
        line: normal(zone.line) * lineWeight,
        angle: evidence.role === "chase" ? normal(zone.angle) * 0.85 + Number(transitioned) * 0.15 : normal(zone.angle),
        continuity: (normal(zone.continuity) * 0.85 + Number(transitioned) * 0.15) * continuityWeight,
        pace: normal(zone.pace), proximity: zone.overtake ? 0 : normal(zone.proximity),
      },
      faults: [
        !zone.clean && "two-wheels-out", !zone.clipping && "clipping", correction && "straightened",
        !requiredDrift && "insufficient-drift", zone.overtake && "overtake",
      ].filter((fault): fault is string => Boolean(fault)),
    };
  });
  const score = perZone.reduce((total, { features: f }) => total + (evidence.role === "lead"
    ? 40 * f.line + 30 * f.angle + 20 * f.continuity + 10 * f.pace
    : 30 * f.line + 25 * f.angle + 35 * f.proximity + 10 * f.continuity), 0) / perZone.length;
  const penalty = evidence.contacts.reduce((total, event) => event.initiator !== pilot ? total
    : total + (event.severity === "light" ? 10 : evidence.relaxedChase ? 15 : 0), 0);
  const faults = evidence.fault ? [evidence.fault] : [];
  const completed = evidence.complete && !evidence.fault;
  return { role: evidence.role, completed, score: completed ? Math.max(0, Math.min(100, score - penalty)) : 0,
    faults, perZone, contacts: evidence.contacts };
}
