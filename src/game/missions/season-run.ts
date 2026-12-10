import { TICKS_PER_SECOND } from "./delivery";
import { abandonAttempt, beginAttempt, confirmAttempt, startAttempt, stepAttempt } from "./session";
import { settleAttempt } from "./settle";
import type { AttemptFrame, RaceResult, RunPlan, VehicleState } from "./types";

export const SEASON_COUNTDOWN_TICKS = 3 * TICKS_PER_SECOND;

export class SeasonRun {
  readonly state;
  countdownTicks = SEASON_COUNTDOWN_TICKS;
  result?: RaceResult;
  saving = false;

  constructor(attemptId: string, plan: RunPlan, body: VehicleState) {
    this.state = beginAttempt(plan, attemptId, body);
  }

  tickCountdown(): void {
    if (this.state.phase !== "countdown") return;
    if (--this.countdownTicks === 0) startAttempt(this.state);
  }

  step(frame: AttemptFrame): RaceResult | undefined {
    const outcome = stepAttempt(this.state, frame);
    if (!outcome) return;
    this.result = settleAttempt(this.state.plan, outcome);
    return this.result;
  }

  abandon(): void {
    abandonAttempt(this.state);
  }

  async confirm<Receipt>(commit: (result: RaceResult) => Promise<Receipt | undefined>): Promise<Receipt | undefined> {
    if (!this.result || this.state.phase !== "settling" || this.saving) return;
    this.saving = true;
    try {
      const receipt = await commit(this.result);
      if (receipt !== undefined) confirmAttempt(this.state);
      return receipt;
    } finally {
      this.saving = false;
    }
  }
}
