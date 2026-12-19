import { Car } from "../car";
import type { CompetitionScenario } from "./scenario";
import { TICKS_PER_SECOND } from "../missions/delivery";
import { crossGate, GateProgress, type GateCrossing, type GatePoint, type GateProbes } from "../missions/gates";
import type { JudgeOutcome } from "../missions/types";
import { CarContact } from "../vehicle/car-contact";
import { COAST, type DriveCommand } from "../vehicle/drive-command";
import type { World } from "../world";
import { RaceLine, ScriptedRival } from "./rivals";
import { beginSprint, sprintResult, stepSprint, type RaceReplayFrame } from "./sprint";
import { beginPass, pursuitGap, requiredDriftSeconds, scorePass, stepTandem, type ContactVerdict, type Pilot, type ScoreCard, type TandemObservation } from "./tandem";

const HOLD = { ...COAST, brake: 1 };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const pose = (car: Car) => ({ x: car.pos.x, y: car.airY, z: car.pos.z, heading: car.heading });
const parts = (car: Car) => ({
  hp: car.hp, wrecked: car.wrecked, wheelLost: car.wheelLost, spoilerLost: car.spoilerLost, bumperLost: car.bumperLost,
});
const cut = (from: GateProbes, to: GateProbes, fraction: number): GateProbes => {
  const part = (a: GatePoint, b: GatePoint) => ({ x: lerp(a.x, b.x, fraction), y: lerp(a.y, b.y, fraction), z: lerp(a.z, b.z, fraction) });
  return { center: part(from.center, to.center), nose: part(from.nose, to.nose) };
};

export interface TandemPassReport {
  player: ScoreCard;
  rival: ScoreCard;
  verdict?: ContactVerdict;
}
export interface CompetitionStep {
  judge?: JudgeOutcome;
  restartCountdown?: string;
  impact?: number;
}
export interface ReplayRun { label: string; frames: RaceReplayFrame[]; focusTick?: number; marker?: GatePoint }

export class CompetitionDriving {
  readonly line: RaceLine;
  private readonly contact = new CarContact();
  private readonly initialPlayer;
  private readonly initialRival;
  private settledPlayer;
  private finishedBody?: ReturnType<typeof parts>;
  private controller!: ScriptedRival;
  private playerGates!: GateProgress;
  private rivalGates!: GateProgress;
  private sprint = beginSprint();
  private playerPass = beginPass("lead", []);
  private rivalPass = beginPass("chase", []);
  private playerArcs = new Set<string>();
  private rivalArcs = new Set<string>();
  private tick = 0;
  private judgeTick = 0;
  private passIndex = 0;
  private pairIndex = 0;
  private incidentRetries = 0;
  private incident?: ContactVerdict;
  private readonly incidents: ContactVerdict[] = [];
  private pairs: TandemPassReport[][] = [[]];
  private replay: ReplayRun[] = [];
  private frames: RaceReplayFrame[] = [];
  private firstSprintContact?: ReplayRun;
  private playerCleared = false;
  private rivalCleared = false;
  private previousLeadBrake = 0;
  private scoredContactActive = false;
  private playerStation = 0;
  private rivalStation = 0;
  private leaderPaceScale = 1;
  private readonly rivalLeadHistory: TandemObservation[] = [];
  private readonly playerLeadHistory: TandemObservation[] = [];

  constructor(
    readonly scenario: CompetitionScenario, readonly player: Car,
    readonly rival = new Car(scenario.rivalSpec), private readonly rivalPace = 1,
  ) {
    this.line = new RaceLine(scenario.line);
    this.initialPlayer = parts(player);
    this.initialRival = parts(rival);
    this.settledPlayer = this.initialPlayer;
    this.setupPass();
  }

  get rivalDecision() { return this.controller.decision; }

  get nextGate() {
    return this.scenario.gates.find(gate => gate.id === this.playerGates.nextGateIds[0]);
  }

  get body() {
    const current = this.finishedBody ?? parts(this.player);
    const previous = this.settledPlayer;
    return {
      hp: Math.min(current.hp, previous.hp), wrecked: current.wrecked || previous.wrecked,
      wheelLost: current.wheelLost || previous.wheelLost, spoilerLost: current.spoilerLost || previous.spoilerLost,
      bumperLost: current.bumperLost || previous.bumperLost,
    };
  }

  get remainingSeconds(): number {
    return Math.max(0, this.passLimit - this.tick / TICKS_PER_SECOND);
  }

  private get passLimit(): number {
    return this.scenario.family === "sprint" ? this.scenario.referenceTime * 2 : this.scenario.roleTimeLimit;
  }

  private get playerChases(): boolean {
    return this.scenario.family === "tandem" && (this.passIndex === 0) === (this.scenario.initialRole === "chase");
  }

  get falseStart(): boolean { return this.sprint.player.falseStart; }

  get hudText(): string {
    if (this.scenario.family === "sprint") {
      const gateDifference = this.sprint.player.splits.length - this.sprint.rival.splits.length;
      const ahead = gateDifference === 0 ? this.playerStation >= this.rivalStation : gateDifference > 0;
      const remaining = this.sprint.player.finish || this.sprint.player.dnf ? "Ждём финиша соперника"
        : `${ahead ? "1-е место" : "2-е место"} · ${Math.round(Math.abs(this.playerStation - this.rivalStation))} м`;
      return remaining + (this.sprint.player.falseStart ? " · Фальстарт +2 с" : "");
    }
    const role = this.playerChases ? "Преследующий" : "Ведущий";
    const arc = this.scenario.arcs.findIndex(entry => this.playerArcs.has(entry.entry));
    const gap = this.rivalStation - this.playerStation - this.player.trafficFootprint.halfLength - this.rival.trafficFootprint.halfLength;
    const [near, far] = pursuitGap(2 * this.player.trafficFootprint.halfLength);
    const arcScored = arc >= 0 && this.playerPass.zones[arc].longestStreak >= requiredDriftSeconds(this.playerPass) - 1e-9;
    let pursuit = "";
    if (this.playerChases) {
      if (this.rivalStation < this.playerStation) pursuit = "Вернись за ведущего";
      else if (gap < near) pursuit = "Оставь зазор";
      else if (gap > far) pursuit = "Догоняй";
      else pursuit = "Держи зазор";
    }
    const target = this.scenario.clubTarget;
    const points = target && this.passIndex > 0 ? Math.floor(this.pairs[this.pairIndex][0].player.score) : 0;
    return [
      `Проезд ${this.passIndex + 1}/2 · ${role}`,
      target ? `${points}/${target} очков` : "",
      arc >= 0 ? `Дуга ${arc + 1} · ${arcScored ? "зачтена" : "ручник в повороте"}` : "",
      this.playerPass.complete ? "Ждём финиша соперника" : pursuit,
    ].filter(Boolean).join(" · ");
  }

  onPassReset?: () => void;

  private setupPass(): void {
    this.finishedBody = undefined;
    this.onPassReset?.();
    const { scenario, player, rival } = this;
    const tandem = scenario.family === "tandem";
    const swap = this.playerChases;
    const playerSpawn = swap ? scenario.rivalSpawn : scenario.playerSpawn;
    const rivalSpawn = swap ? scenario.playerSpawn : scenario.rivalSpawn;
    player.resetPose(playerSpawn.x, playerSpawn.z, playerSpawn.heading, playerSpawn.elevation);
    rival.resetPose(rivalSpawn.x, rivalSpawn.z, rivalSpawn.heading, rivalSpawn.elevation);
    player.restoreBody(this.initialPlayer);
    rival.restoreBody(this.initialRival);
    this.contact.reset();
    this.playerGates = new GateProgress(scenario.gates, tandem ? scenario.firstGates : [scenario.playerStart]);
    this.rivalGates = new GateProgress(scenario.gates, tandem ? scenario.firstGates : [scenario.rivalStart]);
    this.controller = new ScriptedRival(this.line, tandem ? swap ? scenario.lead : scenario.chase : scenario.sprint, this.rivalPace);
    this.playerPass = beginPass(swap ? "chase" : "lead", tandem ? scenario.arcs : [], swap);
    this.leaderPaceScale = 1;
    this.rivalPass = beginPass(swap ? "lead" : "chase", tandem ? scenario.arcs : []);
    this.playerArcs.clear();
    this.rivalArcs.clear();
    this.playerLeadHistory.length = 0;
    this.rivalLeadHistory.length = 0;
    this.frames = [this.snapshot(0)];
    this.playerCleared = false;
    this.rivalCleared = false;
    this.previousLeadBrake = 0;
    this.scoredContactActive = false;
    this.tick = 0;
    this.playerStation = this.line.project(player.pos).s;
    this.rivalStation = this.line.project(rival.pos).s;
  }

  private snapshot(tick: number): RaceReplayFrame {
    return { tick, player: pose(this.player), rival: pose(this.rival) };
  }

  private observation(car: Car, world: World, station: number, crossings: readonly GateCrossing[]): TandemObservation {
    const progress = this.line.project(car.pos, this.line.at(Math.max(0, station - 18)).index, this.line.at(station + 18).index);
    const fwdX = Math.sin(car.heading), fwdZ = Math.cos(car.heading);
    const trackError = car.heading - Math.atan2(progress.dx, progress.dz);
    let wheelsOut = 0;
    for (const axle of [-1.15, 1.15]) for (const side of [-0.7, 0.7]) {
      const support = world.roadSupportAt(car.pos.x + axle * fwdX + side * fwdZ,
        car.pos.z + axle * fwdZ - side * fwdX, car.airY, [this.scenario.gates[0].allowedEdges[0]]);
      if (support?.layerId !== 0 || Math.abs(support.height - car.airY) > 0.55) wheelsOut++;
    }
    return {
      station: progress.s, lateral: progress.lateral, speed: car.vel.length(), headingError: Math.atan2(Math.sin(trackError), Math.cos(trackError)),
      angle: Math.atan2(car.vel.x * fwdZ - car.vel.z * fwdX, car.vel.x * fwdX + car.vel.z * fwdZ),
      trackSpeed: car.vel.x * progress.dx + car.vel.z * progress.dz, wheelsOut, crossings,
    };
  }

  step(dt: number, input: Readonly<DriveCommand>, world: World, countdown: boolean): CompetitionStep {
    const { player, rival, scenario } = this;
    const tandem = scenario.family === "tandem";
    if (tandem && scenario.rollingStart && this.tick === 0 && !countdown) {
      for (const car of [player, rival]) {
        if (car.vel.lengthSq() < 1) car.forward(car.vel).multiplyScalar(scenario.rollingStart);
      }
    }
    const before = this.snapshot(this.tick);
    const playerPrevious = player.gateProbes();
    const rivalPrevious = rival.gateProbes();
    const playerDone = Boolean(this.sprint.player.finish || this.sprint.player.dnf || this.playerPass.complete || this.playerPass.fault);
    const rivalDone = Boolean(this.sprint.rival.finish || this.sprint.rival.dnf || this.rivalPass.complete || this.rivalPass.fault);
    const rivalGate = scenario.gates.find(gate => gate.id === this.rivalGates.nextGateIds[0]);
    const grip = world.puddleAt(rival.pos.x, rival.pos.z, rival.airY) ? 0.79 : world.isCobble(rival.pos.x, rival.pos.z) ? 0.88
      : world.isOnRoad(rival.pos.x, rival.pos.z, rival.airY) ? 1 : 0.68;
    const clearFinish = (car: Car): DriveCommand => {
      const gate = scenario.gates.at(-1)!;
      const beyond = (car.pos.x - gate.center.x) * gate.forwardXZ.x + (car.pos.z - gate.center.z) * gate.forwardXZ.z;
      const heading = Math.atan2(gate.forwardXZ.x, gate.forwardXZ.z) - car.heading;
      const steer = -Math.max(-1, Math.min(1, Math.atan2(Math.sin(heading), Math.cos(heading)) * 2));
      if (beyond >= 10) return HOLD;
      return { ...COAST, steer, throttle: car.speed < 7 ? 0.6 : 0 };
    };
    if (this.playerChases && !countdown && !rivalDone) {
      const bodyLength = player.trafficFootprint.halfLength * 2;
      const gap = this.rivalStation - this.playerStation - player.trafficFootprint.halfLength - rival.trafficFootprint.halfLength;
      const assistance = (gap - bodyLength * 2.5) / (bodyLength * 4);
      const target = 1 - 0.16 * Math.max(0, Math.min(1, assistance));
      this.leaderPaceScale = lerp(this.leaderPaceScale, target, Math.min(1, dt * 2));
    }
    const rivalCommand = countdown ? HOLD : this.rivalPass.complete || this.sprint.rival.finish ? clearFinish(rival)
      : this.controller.command(rival, player, this.tick, rivalGate, rivalDone, grip, this.leaderPaceScale);
    const playerCommand = this.playerPass.complete || this.sprint.player.finish ? clearFinish(player)
      : playerDone || countdown && scenario.family === "tandem" ? HOLD : input;
    const pre = [
      this.observation(player, world, this.playerStation, []),
      this.observation(rival, world, this.rivalStation, []),
    ] as const;
    const playerMove = player.step(dt, playerCommand, world, tandem);
    const rivalMove = rival.step(dt, rivalCommand, world, tandem);
    const impact = this.contact.resolve(player, rival, playerPrevious.center, rivalPrevious.center);
    for (const [car, move] of [[player, playerMove], [rival, rivalMove]] as const) {
      if (move.impact > 3) car.damageCar(move.impact * 0.9);
      if (move.rolled) car.damageCar(20);
      if (car.airY <= 0 && world.isOpenWater(car.pos.x, car.pos.z)) car.damageCar(car.hp);
      if (car.hp <= 0) car.wrecked = true;
    }
    const fraction = impact?.fraction ?? 1;
    const motion = {
      tick: this.tick + 1, kind: "drive" as const,
      supportAt: (point: GatePoint, allowed: readonly string[]) => world.roadSupportAt(point.x, point.z, point.y, allowed),
    };
    const physical = (car: Car, move: typeof playerMove, gates: GateProgress, stopped: boolean) => {
      if (!move.motion || move.airborne || car.isFlipping || stopped || car.hp <= 0) return [];
      const end = cut(move.motion.from, move.motion.to, fraction);
      return gates.advance(move.motion.from, end, motion).map(crossing => ({ ...crossing, fraction: crossing.fraction * fraction }));
    };
    const playerCrossed = physical(player, playerMove, this.playerGates, playerDone);
    const rivalCrossed = physical(rival, rivalMove, this.rivalGates, rivalDone);
    if (!countdown) { this.tick++; this.judgeTick++; }
    const after = this.snapshot(this.tick);
    const impactSpeed = Math.max(playerMove.impact, impact?.firstImpact ? impact.closingSpeed : 0);
    if ((countdown && (playerCrossed.length || rivalCrossed.length)) || this.tick % 6 === 0 || impact?.firstImpact) {
      if (!countdown || playerCrossed.length || rivalCrossed.length) this.frames.push(after);
    }
    const progress = [this.observation(player, world, this.playerStation, playerCrossed),
      this.observation(rival, world, this.rivalStation, rivalCrossed)] as const;
    if (progress[0].wheelsOut < 4) this.playerStation = progress[0].station;
    if (progress[1].wheelsOut < 4) this.rivalStation = progress[1].station;
    if (scenario.family === "sprint") {
      if (!this.firstSprintContact && impact?.firstImpact) {
        const a = before.player, b = before.rival;
        const contactA = cut(playerPrevious, player.gateProbes(), impact.fraction).center;
        const contactB = cut(rivalPrevious, rival.gateProbes(), impact.fraction).center;
        this.firstSprintContact = {
          label: "Первый контакт", frames: [{ tick: before.tick,
            player: { ...contactA, heading: a.heading }, rival: { ...contactB, heading: b.heading } }, after],
          focusTick: before.tick,
          marker: { x: (contactA.x + contactB.x) / 2, y: (contactA.y + contactB.y) / 2, z: (contactA.z + contactB.z) / 2 },
        };
      }
      const crossedFinish = (move: typeof playerMove, gates: GateProgress) => {
        if (!move.motion || gates.complete) return false;
        return !!crossGate(scenario.gates.at(-1)!, move.motion.from.nose, cut(move.motion.from, move.motion.to, fraction).nose, motion);
      };
      this.playerCleared ||= crossedFinish(playerMove, this.playerGates);
      this.rivalCleared ||= crossedFinish(rivalMove, this.rivalGates);
      this.sprint = stepSprint(this.sprint, {
        countdown, from: before, to: after, limitTicks: this.passLimit * TICKS_PER_SECOND,
        player: { startCrossed: playerCrossed.some(c => c.gateId === scenario.playerStart), gates: playerCrossed,
          finished: this.playerGates.complete, destroyed: player.hp <= 0, missedGate: this.playerCleared },
        rival: { startCrossed: rivalCrossed.some(c => c.gateId === scenario.rivalStart), gates: rivalCrossed,
          finished: this.rivalGates.complete, destroyed: rival.hp <= 0, missedGate: this.rivalCleared },
      });
      // Once the AI clears the finish, its impacts cannot change the repair bill.
      if (this.sprint.player.finish || this.sprint.player.dnf) this.finishedBody ??= parts(player);
      const judge = countdown ? undefined : sprintResult(this.sprint, this.tick);
      if (judge) {
        this.saveReplay("Спринт");
        if (this.firstSprintContact) this.replay.push(this.firstSprintContact);
        for (const [pilot, label] of [["player", "Вы"], ["rival", scenario.name]] as const) {
          const finish = this.sprint[pilot].finish;
          if (finish) this.replay.push({ label: `Фотофиниш · ${label}`, frames: [finish.from, finish.to], focusTick: finish.stamp, marker: finish.crossing.point });
        }
        judge.metrics = { ...judge.metrics, rivalName: scenario.name, replay: this.replay };
      }
      return { judge, impact: impactSpeed };
    }
    if (countdown) return {};
    return { ...this.updateTandem(dt, pre, progress, playerCommand, rivalCommand, impact), impact: impactSpeed };
  }

  private saveReplay(label: string, focusTick?: number): void {
    this.frames.push(this.snapshot(this.tick));
    this.replay.push({ label, frames: this.frames, focusTick });
  }

  private updateTandem(
    dt: number, before: readonly [TandemObservation, TandemObservation], current: readonly [TandemObservation, TandemObservation],
    playerCommand: Readonly<DriveCommand>, rivalCommand: Readonly<DriveCommand>,
    impact: ReturnType<CarContact["resolve"]>,
  ): CompetitionStep {
    const { scenario, player, rival } = this;
    if (scenario.family !== "tandem") return {};
    const [a, b] = current;
    const lengthA = player.trafficFootprint.halfLength * 2, lengthB = rival.trafficFootprint.halfLength * 2;
    const playerLeads = !this.playerChases;
    const leadBrake = playerLeads ? playerCommand.brake : rivalCommand.brake;
    const separated = Math.abs(a.station - b.station) > 0.5 * (lengthA + lengthB) + 1
      || Math.abs(a.lateral - b.lateral) > player.trafficFootprint.halfWidth + rival.trafficFootprint.halfWidth + 0.6;
    if (separated && !impact) this.scoredContactActive = false;
    const playerDone = this.playerPass.complete || this.playerPass.fault;
    const rivalDone = this.rivalPass.complete || this.rivalPass.fault;
    if (!playerDone && !rivalDone && impact?.firstImpact && !this.scoredContactActive) {
      this.scoredContactActive = true;
      const verdict = this.contactVerdict(before, impact.closingSpeed, leadBrake, playerLeads);
      this.playerPass.contacts.push(verdict);
      this.rivalPass.contacts.push(verdict);
      if (verdict.severity === "strong") {
        this.saveReplay(`Удар · проезд ${this.passIndex + 1}`, this.tick);
        this.incidents.push(verdict);
        if (this.incidentRetries++ === 0) {
          this.incident = verdict;
          this.setupPass();
          return { restartCountdown: verdict.initiator
            ? `Повтор проезда · виновник ${verdict.initiator === "player" ? "вы" : scenario.name}`
            : "Повтор проезда · спорный контакт" };
        }
        if (!verdict.initiator) return { judge: this.tandemResult("failed", "undetermined-contact") };
        const culprit = verdict.initiator === "player" ? this.playerPass : this.rivalPass;
        culprit.fault = "contact";
      }
    }
    this.previousLeadBrake = leadBrake;
    const leaderHistory = playerLeads ? this.playerLeadHistory : this.rivalLeadHistory;
    const leader = playerLeads ? a : b;
    leaderHistory.push(leader);
    if (leaderHistory.length > (this.playerChases ? 240 : 120)) leaderHistory.shift();
    const nearest = (chaser: TandemObservation) => {
      const match = leaderHistory.filter(sample => sample.wheelsOut < 2 && sample.trackSpeed > 3 && Math.abs(sample.headingError) < 0.8)
        .reduce((best, sample) => !best || Math.abs(sample.station - chaser.station) < Math.abs(best.station - chaser.station)
          ? sample : best, undefined as TandemObservation | undefined);
      return { ...(match ?? leader), matched: !!match && Math.abs(match.station - chaser.station) < (this.playerChases ? 6 : 4), station: leader.station };
    };
    this.playerPass.transition ||= a.crossings.some(gate => gate.gateId === scenario.transition);
    this.rivalPass.transition ||= b.crossings.some(gate => gate.gateId === scenario.transition);
    if (!playerDone && player.hp <= 0) this.playerPass.fault = "destroyed";
    if (!rivalDone && rival.hp <= 0) this.rivalPass.fault = "destroyed";
    stepTandem(this.playerPass, a, playerLeads ? undefined : nearest(a), scenario.arcs, this.playerArcs, dt, lengthA, lengthB);
    stepTandem(this.rivalPass, b, playerLeads ? nearest(b) : undefined, scenario.arcs, this.rivalArcs, dt, lengthB, lengthA);
    this.playerPass.complete = this.playerGates.complete;
    this.rivalPass.complete = this.rivalGates.complete;
    if (this.remainingSeconds <= 0) {
      if (!this.playerPass.complete) this.playerPass.fault ??= "missed-gate";
      if (!this.rivalPass.complete) this.rivalPass.fault ??= "missed-gate";
    }
    if (this.playerPass.complete || this.playerPass.fault) this.finishedBody ??= parts(player);
    if (!(this.playerPass.complete || this.playerPass.fault) || !(this.rivalPass.complete || this.rivalPass.fault)) return {};
    const pair = this.pairs[this.pairIndex];
    if (this.incident?.initiator) {
      const offender = this.incident.initiator === "player" ? this.playerPass : this.rivalPass;
      if (!offender.relaxedChase) offender.fault = "contact";
      offender.contacts.unshift(this.incident);
    }
    pair.push({ player: scorePass(this.playerPass, "player"), rival: scorePass(this.rivalPass, "rival") });
    this.settledPlayer = this.body;
    this.saveReplay(`${this.pairIndex ? "Дополнительная пара · " : ""}Проезд ${this.passIndex + 1}`);
    this.incidentRetries = 0;
    this.incident = undefined;
    if (this.passIndex === 0) {
      this.passIndex = 1;
      this.setupPass();
      return { restartCountdown: this.playerChases ? "Смена ролей · теперь вы преследуете" : "Смена ролей · теперь вы ведёте" };
    }
    const playerTotal = pair.reduce((total, pass) => total + pass.player.score, 0);
    const completed = pair.every(({ player }) => player.completed && player.score > 0);
    if (!completed) return { judge: this.tandemResult("lost", "tandem-score", playerTotal) };
    const qualified = pair.every(({ player }) => (scenario.clubTarget || player.role === "chase")
      ? player.perZone.some(zone => zone.requiredDrift) : player.perZone.every(zone => zone.requiredDrift));
    if (!qualified) return { judge: this.tandemResult("lost", "required-arcs", playerTotal) };
    if (scenario.clubTarget) return {
      judge: this.tandemResult(playerTotal >= scenario.clubTarget ? "won" : "lost", "club-score", playerTotal),
    };
    const rivalTotal = pair.reduce((total, pass) => total + pass.rival.score, 0);
    if (Math.abs(playerTotal - rivalTotal) <= 1 + 1e-12) {
      if (this.pairIndex === 1) return { judge: this.tandemResult("tied", "score-tie", playerTotal) };
      this.pairIndex = 1;
      this.passIndex = 0;
      this.pairs.push([]);
      this.setupPass();
      return { restartCountdown: "Равные баллы · дополнительная пара проездов" };
    }
    return { judge: this.tandemResult(playerTotal > rivalTotal ? "won" : "lost", "tandem-score", playerTotal) };
  }

  private tandemResult(status: JudgeOutcome["status"], reason: string, score?: number): JudgeOutcome {
    return { status, reason, eventTick: this.judgeTick,
      metrics: { score, tandem: this.pairs, incidents: this.incidents, rivalName: this.scenario.name, replay: this.replay,
        clubTarget: this.scenario.family === "tandem" ? this.scenario.clubTarget : undefined } };
  }

  private contactVerdict(
    before: readonly [TandemObservation, TandemObservation], closing: number, leaderBrake: number, playerLeads: boolean,
  ): ContactVerdict {
    const [a, b] = before;
    const rear = a.station < b.station ? a : b;
    const front = rear === a ? b : a;
    const rearPilot = rear === a ? "player" : "rival";
    const frontPilot = rear === a ? "rival" : "player";
    const sameLane = Math.abs(a.lateral - b.lateral) < 1.8;
    const rearEnd = sameLane && front.station - rear.station >= 2 && rear.trackSpeed - front.trackSpeed > 1.2;
    const unexpected = rearEnd && frontPilot === (playerLeads ? "player" : "rival") &&
      this.previousLeadBrake < 0.2 && leaderBrake > 0.8 && this.playerArcs.size === 0 && this.rivalArcs.size === 0;
    const aAcross = Math.abs(a.lateral) > 1.8 && Math.abs(a.headingError + a.angle) > 0.3;
    const bAcross = Math.abs(b.lateral) > 1.8 && Math.abs(b.headingError + b.angle) > 0.3;
    const severity = closing >= 5 ? "strong" : "light";
    if (unexpected && !aAcross && !bAcross) return { tick: this.tick, severity, initiator: frontPilot, reason: "unexpected-brake" };
    if (rearEnd && !aAcross && !bAcross) return { tick: this.tick, severity, initiator: rearPilot, reason: "rear-end" };
    if (!rearEnd && aAcross !== bAcross) return { tick: this.tick, severity, initiator: aAcross ? "player" : "rival", reason: "crossed-line" };
    return { tick: this.tick, severity, reason: "undetermined" };
  }
}
