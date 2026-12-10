import type { CompetitionScenario } from "../race/scenario";
import type { WorldMapId } from "../types";
import type { GateDef } from "./gates";
import type { MissionDefinition, PointXZ, RunPlan } from "./types";

export const SEASON_BUILD = import.meta.env.VITE_GAME_RELEASE === "season";
export const SEASON_FIXTURE = SEASON_BUILD && import.meta.env.VITE_SEASON_FIXTURE === "1";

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

export const INTEGRATION_DELIVERY: SeasonCard = {
  title: "Контрольная доставка",
  description: "Довези груз до отмеченного бокса и остановись на 0,7 с.",
  launch: "story",
  rewardKey: "story:T06-FIXTURE",
  route: { mapId: "tokyo", spawn: { x: 0, z: 16, heading: 0 }, trafficSeed: 86006 },
  mission: {
    missionId: "T06-FIXTURE", family: "delivery", routeVersion: 1, rulesVersion: 1,
    rules: {
      base: 10000, minimumCargo: 0.6, timeLimit: 35, showZones: [],
      items: [{ id: "shipment", value: 1, required: true, minimum: 0.6 }],
      stops: [{ id: "test-bay", recipient: "Получатель", holdSeconds: 0.7,
        bay: { x: 0, z: 32, radius: 5, layerId: 0, edgeId: "legacy-north-south-3" } }],
    },
  },
};
