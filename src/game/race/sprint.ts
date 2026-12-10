import { TICKS_PER_SECOND } from "../missions/delivery";
import type { GateCrossing } from "../missions/gates";
import type { JudgeOutcome } from "../missions/types";

export interface ReplayPose { x: number; y: number; z: number; heading: number }
export interface RaceReplayFrame {
  tick: number;
  player: ReplayPose;
  rival: ReplayPose;
}
export interface SprintParticipant {
  falseStart: boolean;
  splits: readonly GateCrossing[];
  raw?: number;
  adjusted?: number;
  finish?: { stamp: number; from: RaceReplayFrame; to: RaceReplayFrame; crossing: GateCrossing };
  dnf?: "destroyed" | "missed-gate" | "timeout";
}
export interface SprintState { player: SprintParticipant; rival: SprintParticipant }
interface SprintFrame {
  countdown: boolean;
  limitTicks: number;
  from: RaceReplayFrame;
  to: RaceReplayFrame;
  player: SprintObservation;
  rival: SprintObservation;
}
interface SprintObservation {
  startCrossed: boolean;
  gates: readonly GateCrossing[];
  finished: boolean;
  destroyed: boolean;
  missedGate: boolean;
}

export function beginSprint(): SprintState {
  return { player: { falseStart: false, splits: [] }, rival: { falseStart: false, splits: [] } };
}

function observe(body: SprintParticipant, input: SprintObservation, frame: SprintFrame): SprintParticipant {
  if (body.finish || body.dnf) return body;
  if (input.destroyed) return { ...body, dnf: "destroyed" };
  if (frame.countdown) return { ...body, falseStart: body.falseStart || input.startCrossed };
  const last = input.gates.at(-1);
  const stamp = last ? frame.from.tick + last.fraction : Infinity;
  const splits = [...body.splits, ...input.gates];
  if (input.finished && last && stamp <= frame.limitTicks) {
    const raw = stamp / TICKS_PER_SECOND;
    return { ...body, splits, raw, adjusted: raw + (body.falseStart ? 2 : 0),
      finish: { stamp, from: frame.from, to: frame.to, crossing: last } };
  }
  if (frame.to.tick >= frame.limitTicks) return { ...body, splits, dnf: input.missedGate ? "missed-gate" : "timeout" };
  return splits.length === body.splits.length ? body : { ...body, splits };
}

export function stepSprint(state: SprintState, frame: SprintFrame): SprintState {
  return { player: observe(state.player, frame.player, frame), rival: observe(state.rival, frame.rival, frame) };
}

export function sprintResult(state: SprintState, now: number): JudgeOutcome | undefined {
  const { player, rival } = state;
  if ((!player.finish && !player.dnf) || (!rival.finish && !rival.dnf)) return;
  const time = Math.max(player.finish?.stamp ?? now, rival.finish?.stamp ?? now);
  const metrics = { sprint: state, recordElapsedTicks: player.finish
    ? player.finish.stamp + (player.falseStart ? 2 * TICKS_PER_SECOND : 0) : undefined };
  if (player.adjusted === undefined && rival.adjusted === undefined) return { status: "failed", reason: "double-dnf", eventTick: time, metrics };
  if (player.adjusted === undefined) return { status: "lost", reason: "player-dnf", eventTick: time, metrics };
  if (rival.adjusted === undefined) return { status: "won", reason: "rival-dnf", eventTick: time, metrics };
  const difference = player.adjusted - rival.adjusted;
  if (Math.abs(difference) <= 0.010 + 1e-12) return { status: "tied", reason: "photo-tie", eventTick: time, metrics };
  return { status: difference < 0 ? "won" : "lost", reason: "adjusted-time", eventTick: time, metrics };
}
