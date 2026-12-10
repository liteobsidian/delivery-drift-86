import type { AttemptAssistance, AttemptStatus, MissionFamily, RunPlan } from "./types";

export interface AssistanceAttempt {
  state: "active" | "abandoned" | "committed";
  plan: Pick<RunPlan, "missionId" | "launch">;
  result?: { status: AttemptStatus };
}

function countsForAssistance(launch: RunPlan["launch"]): boolean {
  return launch === "story" || launch === "free" || launch === "rematch";
}

export function assistanceFor(
  missionId: string, family: MissionFamily, launch: RunPlan["launch"], attempts: readonly AssistanceAttempt[],
): AttemptAssistance | undefined {
  if (launch !== "archive" && !countsForAssistance(launch)) return undefined;
  let losses = 0;
  for (const attempt of attempts) {
    if (attempt.state !== "committed" || attempt.plan.missionId !== missionId || !countsForAssistance(attempt.plan.launch)) continue;
    if (attempt.result?.status !== "failed" && attempt.result?.status !== "lost") continue;
    if (++losses === 3) return family === "delivery" ? "navigation" : "calmer-pace";
  }
  return undefined;
}
