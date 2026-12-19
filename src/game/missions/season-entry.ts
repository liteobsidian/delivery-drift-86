import type { CompetitionScenario } from "../race/scenario";
import type { WorldMapId } from "../types";
import type { GateDef } from "./gates";
import type { MissionDefinition, PointXZ, RunPlan } from "./types";


export interface TwoWayCorridor {
  edgeId: string;
  start: PointXZ;
  end: PointXZ;
  trafficSide?: "right" | "left";
}

export interface SeasonRoute {
  mapId: WorldMapId;
  spawn: PointXZ & { heading: number };
  trafficSeed: number;
  competition?: CompetitionScenario;
  gates?: readonly GateDef[];
  firstGates?: readonly string[];
  wrongWayCorridor?: TwoWayCorridor;
  crossingAlternatives?: { level: string; bypass: string; bypassEdge: string };
}

export interface SeasonCard {
  title: string;
  description: string;
  mission: MissionDefinition;
  route: SeasonRoute;
  launch: RunPlan["launch"];
  timeOfDay?: "day" | "evening" | "night";
  routeVariant?: string;
  rewardKey?: string;
  offerId?: string;
}
