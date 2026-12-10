import type { ProfileRepository } from "../profile/repository";
import type { SeasonRun } from "./season-run";
import type { RunPlan } from "./types";
import { scopedGameName } from "../../staging";

const TAB_ATTEMPT_KEY = scopedGameName("delivery-drift:season-attempt");

function readTabAttempt(): string | undefined {
  try { return sessionStorage.getItem(TAB_ATTEMPT_KEY) ?? undefined; }
  catch { return undefined; }
}

function rememberTabAttempt(id?: string): void {
  try {
    if (id) sessionStorage.setItem(TAB_ATTEMPT_KEY, id);
    else sessionStorage.removeItem(TAB_ATTEMPT_KEY);
  } catch {
    // The active attempt and payout still live in IndexedDB when sessionStorage is blocked.
  }
}

function matchesLaunch(reserved: RunPlan, requested: RunPlan): boolean {
  return reserved.missionId === requested.missionId && reserved.launch === requested.launch
    && reserved.offerId === requested.offerId && reserved.routeVersion === requested.routeVersion
    && reserved.rulesVersion === requested.rulesVersion && reserved.vehicle.carId === requested.vehicle.carId;
}

export async function reserveSeasonAttempt(repository: ProfileRepository, plan: RunPlan, previous?: SeasonRun) {
  const replacement = previous && previous.state.phase !== "result" ? previous.state.attemptId : undefined;
  let response = await repository.beginAttempt(plan, { replaceAttemptId: replacement });
  if (response.kind === "activeAttempt" && !previous && response.attemptId === readTabAttempt()
    && matchesLaunch(response.plan, plan)) {
    response = await repository.beginAttempt(response.plan, { replaceAttemptId: response.attemptId });
  }
  if (response.kind === "started") rememberTabAttempt(response.attemptId);
  return response;
}

export async function abandonSeasonAttempt(repository: ProfileRepository, run: SeasonRun): Promise<boolean> {
  const response = await repository.abandonAttempt(run.state.attemptId);
  if (response.kind !== "abandoned") return false;
  run.abandon();
  rememberTabAttempt();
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
