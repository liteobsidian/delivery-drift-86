import type { GateCrossing } from "./gates";
import type { WorldMapId } from "../types";

export type MissionFamily = "delivery" | "sprint" | "tandem";
export type LaunchType = "story" | "free" | "rematch" | "practice" | "replay" | "archive" | "rental";
export type AttemptPhase = "countdown" | "running" | "paused" | "settling" | "result" | "abandoned";
export type AttemptAssistance = "navigation" | "calmer-pace";
export type AttemptStatus = "completed" | "won" | "lost" | "tied" | "failed";

export interface PointXZ { x: number; z: number }
export interface RoadPosition extends PointXZ { layerId: number | null; edgeId?: string }
export interface DeliveryBay extends PointXZ { radius: number; layerId: number; edgeId?: string }

export interface DeliveryStop {
  id: string;
  recipient: string;
  bay: DeliveryBay;
  holdSeconds: number;
  requiredGates?: readonly string[];
}

export interface CargoItem {
  id: string;
  value: number;
  required: boolean;
  minimum: number;
}

export type ShowViolation = "wrong-way" | "red-light" | "traffic-contact" | "off-road";

export interface ShowZone {
  id: string;
  payer: string;
  observerProtected: boolean;
  entryGate: string;
  exitGate: string;
  line: readonly PointXZ[];
  lateralTolerance: number;
  minAngle: number;
  maxAngle: number;
  exitAngle: number;
}

export interface ShowSample extends PointXZ {
  slipAngle: number;
  supported: boolean;
  controlled: boolean;
  gates?: readonly string[];
  violation?: ShowViolation;
}

export interface Violation {
  kind: ShowViolation | "penalty";
  source: string;
  fine?: number;
}

export interface OptionalDeliverySector {
  id: string;
  title: string;
  entryGate: string;
  exitGate: string;
  edgeId: string;
  timeLimit: number;
  minimumCargo: number;
}

export interface DeliverySectorRecord {
  id: string;
  title: string;
  elapsedTicks: number;
  cargoIntegrity: number;
}

export interface DeliveryRules {
  timeLimit: number;
  base: number;
  minimumCargo: number;
  items: readonly CargoItem[];
  stops: readonly DeliveryStop[];
  showZones: readonly ShowZone[];
  routeStops?: { selectorGate: string; stops: readonly DeliveryStop[] };
  optionalSector?: OptionalDeliverySector;
}

export interface CompetitionRules {
  timeLimit: number;
  prize: number;
  rival: string;
  clubCover?: string;
}

interface MissionIdentity {
  missionId: string;
  routeVersion: number;
  rulesVersion: number;
}

export type MissionDefinition = MissionIdentity & (
  { family: "delivery"; rules: DeliveryRules } |
  { family: "sprint" | "tandem"; rules: CompetitionRules }
);

interface StartOptions {
  routeVariant: string;
  timeOfDay: string;
  mapId?: WorldMapId;
  trafficSeed?: number;
  vehicle: { carId: string; tune: Readonly<Record<string, number>> };
  assistance?: AttemptAssistance;
  rivalPace?: number;
  launch: LaunchType;
  rewardKey?: string;
  offerId?: string;
}

export type RunPlan = MissionDefinition & StartOptions;
export type DeliveryRunPlan = Extract<RunPlan, { family: "delivery" }>;

export interface VehicleState {
  carId: string;
  hp: number;
  maxHp: number;
  wrecked?: boolean;
  bumperLost?: boolean;
  spoilerLost?: boolean;
  wheelLost?: boolean;
}

export interface AttemptMetrics {
  cargoIntegrity?: number;
  showQuality?: number;
  recordElapsedTicks?: number;
  score?: number;
  completedStops?: readonly string[];
  rejectedItem?: string;
  rejectedIntegrity?: number;
  showPasses?: readonly ShowZoneResult[];
  optionalSector?: DeliverySectorRecord;
  [key: string]: unknown;
}

export interface ShowZoneResult {
  zoneId: string;
  payer: string;
  line: number;
  angle: number;
  exit: number;
  quality: number;
  reason?: ShowViolation | "no-entry" | "no-observer" | "no-drift" | "unsafe-exit";
}

export interface JudgeOutcome {
  status: "won" | "lost" | "tied" | "failed";
  reason: string;
  /** Time of the terminal event in fixed simulation ticks, including a sub-tick fraction. */
  eventTick: number;
  metrics: AttemptMetrics;
}

export interface AttemptFrame {
  vehicle: VehicleState;
  position: RoadPosition;
  speed: number;
  cargo?: Readonly<Record<string, number>>;
  flooded?: boolean;
  gates?: readonly string[];
  show?: ShowSample;
  violations?: readonly Violation[];
  judge?: JudgeOutcome;
  gateCrossings?: readonly GateCrossing[];
  optionalSectorSupported?: boolean;
  deferCompetitionFailure?: boolean;
}

export interface AttemptOutcome {
  attemptId: string;
  status: AttemptStatus;
  reason: string;
  elapsedTicks: number;
  metrics: AttemptMetrics;
  vehicle: VehicleState;
  violations: readonly Violation[];
}

export type ReceiptLineKind = "base" | "service-tip" | "show-tip" | "fine" | "club-prize" | "chapter-cost" | "fine-waiver" | "club-cover";

export interface ReceiptLine {
  kind: ReceiptLineKind;
  source: string;
  amount: number;
}

export interface RaceResult extends AttemptOutcome, MissionIdentity {
  version: 1;
  family: MissionFamily;
  rewardKey?: string;
  offerId?: string;
  lines: readonly ReceiptLine[];
  assistance?: AttemptAssistance;
  rivalPace?: number;
  progress?: { missionCompleted?: string };
  optionalSector?: DeliverySectorRecord;
}
