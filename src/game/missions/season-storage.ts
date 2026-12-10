import type { ProfileRepository } from "../profile/repository";
import type { SeasonRun } from "./season-run";
import type { RunPlan } from "./types";
import { scopedGameName } from "../../staging";

const TAB_ATTEMPT_KEY = scopedGameName("delivery-drift:season-attempt");

function rememberTabAttempt(id?: string): void {
  try {
    if (id) sessionStorage.setItem(TAB_ATTEMPT_KEY, id);
    else sessionStorage.removeItem(TAB_ATTEMPT_KEY);
  } catch {
    // The active attempt and payout still live in IndexedDB when sessionStorage is blocked.
  }
}

export async function reserveSeasonAttempt(repository: ProfileRepository, plan: RunPlan, replaceAttemptId?: string) {
  const response = await repository.beginAttempt(plan, { replaceAttemptId });
  if (response.kind === "started") rememberTabAttempt(response.attemptId);
  return response;
}

export async function closeSeasonAttempt(repository: ProfileRepository, attemptId: string): Promise<boolean> {
  const response = await repository.abandonAttempt(attemptId);
  if (response.kind !== "abandoned") return false;
  rememberTabAttempt();
  return true;
}

export async function abandonSeasonAttempt(repository: ProfileRepository, run: SeasonRun): Promise<boolean> {
  if (!await closeSeasonAttempt(repository, run.state.attemptId)) return false;
  run.abandon();
  return true;
}

export async function commitSeasonAttempt(repository: ProfileRepository, run: SeasonRun) {
  const saved = await run.confirm(async (result) => {
    const response = await repository.commitResult(result);
    return response.kind === "committed" || response.kind === "alreadyCommitted" ? response : undefined;
  });
  if (saved) rememberTabAttempt();
  return saved;
}
