import type { CarSpec } from "../types";
import type { GateDef } from "../missions/gates";
import type { PointXZ } from "../missions/types";
import type { RivalScript } from "./rivals";

interface CompetitionBase {
  line: readonly PointXZ[];
  gates: readonly GateDef[];
  playerSpawn: PointXZ & { heading: number; elevation?: number };
  rivalSpawn: PointXZ & { heading: number; elevation?: number };
  rivalSpec: CarSpec;
  name: string;
  routeVersion: number;
  calmerPace?: number;
}

export type CompetitionScenario = CompetitionBase & ({
  family: "sprint";
  playerStart: string;
  rivalStart: string;
  merge: string;
  alternativeLine?: readonly PointXZ[];
  referenceTime: number;
  sprint: RivalScript;
} | {
  family: "tandem";
  initialRole?: "lead" | "chase";
  rollingStart?: number; // m/s when the countdown ends
  clubTarget?: number; // qualifying total across both roles
  firstGates: readonly string[];
  roleTimeLimit: number;
  lead: RivalScript;
  chase: RivalScript;
  arcs: readonly { entry: string; apex: string; exit: string; sign?: -1 | 1 }[];
  transition: string;
});
