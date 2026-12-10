import { PILOTS } from "../manifest";
import { CARS, SEASON_STARTER_CAR } from "../../../config";
import type { CompetitionScenario } from "../../../race/scenario";
export type { CompetitionScenario } from "../../../race/scenario";
import { K03_ROUTE, K05_ROUTE, K06_ROUTE } from "./layout";

export const K03_COMPETITION: CompetitionScenario = {
  ...K03_ROUTE, family: "sprint", routeVersion: 1, name: PILOTS.kirill, referenceTime: 42, calmerPace: 0.88,
  rivalSpec: { ...SEASON_STARTER_CAR, color: 0xffc248 },
  sprint: {
    id: "k03-kirill-v1", role: "sprint",
    speed: [20, 23, 16, 11, 12, 12, 12, 18, 14, 11, 12, 12, 12, 19, 23, 20, 16, 19, 20, 16, 16],
    offset: [4, 4, 1.8, 2, 1, 0, -0.5, 0, 0, 1, 1, 0, -1, 0, 1, 2, 2, 1, 0, 0, 0],
    overtakes: [{ from: 14, to: 17, offset: -4 }],
  },
};

const drift = [0, 0, -0.25, -0.34, -0.35, -0.36, -0.34, -0.29, -0.06, 0.21, 0.33, 0.34, 0.18, 0, 0];
const pace = [15, 15, 15, 14, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13];
export const K05_COMPETITION: CompetitionScenario = {
  ...K05_ROUTE, family: "tandem", routeVersion: 1, name: PILOTS.timur, roleTimeLimit: 60, calmerPace: 0.95,
  arcs: K05_ROUTE.arcs.map((arc, index) => ({ ...arc, sign: index === 0 ? 1 : -1 })),
  transition: "k05-transition",
  rivalSpec: { ...CARS[0], color: 0x54dbc8 },
  lead: { id: "k05-timur-v1-lead", role: "lead", speed: pace, drift,
    offset: [0, 0, 0, -1, -2, -2, -2, 0, 0, 1, 1, 1, 0, 0, 0] },
  chase: { id: "k05-timur-v1-chase", role: "chase", speed: pace.map(speed => speed + 1), drift,
    offset: [0, 0, 0, -1, -2, -2, -2, 0, 0, 1, 1, 1, 0, 0, 0] },
};


export const K06_COMPETITION: CompetitionScenario = {
  ...K06_ROUTE, family: "sprint", routeVersion: 1, name: PILOTS.kirill, referenceTime: 42, calmerPace: 0.88,
  rivalSpec: K03_COMPETITION.rivalSpec,
  sprint: {
    id: "k06-kirill-v1", role: "sprint",
    speed: [20, 22, 23, 24, 23, 22, 21, 22, 22, 17,
      13, 15, 21, 24, 23, 17, 15, 17, 22, 22, 18,
      18, 15, 13, 13, 16, 17, 22, 23, 23, 22],
    offset: [4, 4, 3.7, 3.6, 4, 4, 3.5, 3.2, 2.6, 2,
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
      2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  },
};
