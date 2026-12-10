import type { PointXZ, ShowSample, ShowZone, ShowZoneResult } from "./types";

export function showTipAmount(base: number, quality: number): number {
  return Math.round(0.2 * base * quality);
}

interface ZoneSegment {
  start: PointXZ;
  dx: number;
  dz: number;
  length: number;
  offset: number;
}

interface Projection { progress: number; lateral: number }

export interface ShowTracker {
  phase: "waiting" | "active" | "finished";
  result: ShowZoneResult;
  segments: ZoneSegment[];
  length: number;
  farthest: number;
  previous?: Projection & { angle: number; supported: boolean };
  controlled: boolean;
  lineLength: number;
  angleLength: number;
}

export function beginShowZone(zone: ShowZone): ShowTracker {
  const segments: ZoneSegment[] = [];
  let length = 0;
  for (let index = 1; index < zone.line.length; index++) {
    const start = zone.line[index - 1];
    const end = zone.line[index];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const segmentLength = Math.hypot(dx, dz);
    if (!segmentLength) continue;
    segments.push({ start, dx, dz, length: segmentLength, offset: length });
    length += segmentLength;
  }
  return {
    phase: "waiting", segments, length, farthest: 0, controlled: false, lineLength: 0, angleLength: 0,
    result: { zoneId: zone.id, payer: zone.payer, line: 0, angle: 0, exit: 0, quality: 0, reason: "no-entry" },
  };
}

function project(segments: readonly ZoneSegment[], point: PointXZ): Projection {
  let closest = { progress: 0, lateral: Infinity };
  for (const segment of segments) {
    const { start, dx, dz, length, offset } = segment;
    const fraction = Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.z - start.z) * dz) / (length * length)));
    const lateral = Math.hypot(point.x - start.x - dx * fraction, point.z - start.z - dz * fraction);
    if (lateral < closest.lateral) closest = { progress: offset + length * fraction, lateral };
  }
  return closest;
}

export function stepShowZone(tracker: ShowTracker, sample: ShowSample, zone: ShowZone): void {
  if (sample.violation) {
    tracker.phase = "finished";
    tracker.result = { ...tracker.result, quality: 0, reason: sample.violation };
    return;
  }
  if (tracker.phase === "finished") return;
  if (tracker.phase === "waiting") {
    if (!sample.gates?.includes(zone.entryGate)) return;
    tracker.phase = "active";
  }
  const projection = project(tracker.segments, sample);
  const angle = Math.abs(sample.slipAngle);
  const inAngle = sample.supported && angle >= zone.minAngle && angle <= zone.maxAngle;
  const previous = tracker.previous;
  if (previous && projection.progress > tracker.farthest) {
    const distance = projection.progress - Math.max(previous.progress, tracker.farthest);
    const line = (lateral: number) => Math.max(0, 1 - lateral / zone.lateralTolerance);
    tracker.lineLength += distance * (line(previous.lateral) + line(projection.lateral)) / 2;
    tracker.angleLength += distance * (Number(previous.supported && previous.angle >= zone.minAngle && previous.angle <= zone.maxAngle)
      + Number(inAngle)) / 2;
    if (distance > 0 && inAngle && sample.controlled && projection.lateral <= zone.lateralTolerance) tracker.controlled = true;
  }
  tracker.farthest = Math.max(tracker.farthest, projection.progress);
  tracker.previous = { ...projection, angle, supported: sample.supported };
  if (!sample.gates?.includes(zone.exitGate)) return;

  tracker.phase = "finished";
  const line = tracker.length > 0 ? tracker.lineLength / tracker.length : 0;
  const stability = tracker.length > 0 ? tracker.angleLength / tracker.length : 0;
  const exit = Number(sample.supported && angle <= zone.exitAngle && projection.lateral <= zone.lateralTolerance);
  const reason = !zone.observerProtected ? "no-observer" : !exit ? "unsafe-exit" : !tracker.controlled ? "no-drift" : undefined;
  tracker.result = { zoneId: zone.id, payer: zone.payer, line, angle: stability, exit, reason,
    quality: reason ? 0 : 0.4 * line + 0.35 * stability + 0.25 * exit };
}

export function scoreShowZone(samples: readonly ShowSample[], zone: ShowZone): ShowZoneResult {
  const tracker = beginShowZone(zone);
  for (const sample of samples) stepShowZone(tracker, sample, zone);
  return tracker.result;
}
