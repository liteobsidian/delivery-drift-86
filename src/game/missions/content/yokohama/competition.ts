import { CARS, SEASON_STARTER_CAR } from "../../../config";
import type { CompetitionScenario } from "../../../race/scenario";
import type { SeasonCard } from "../../season-entry";
import { gate, finalCommon, finalInside, finalOutside, finalStart, sprint, tandem } from "./layout";
import { YOKOHAMA_RU } from "./ru";

const ken = { ...SEASON_STARTER_CAR, color: 0x379bba };
const mika = { ...CARS[0], color: 0xb266a4 };
const sprintGrid = { playerStart: "y03-player", rivalStart: "y03-ken", merge: "y03-merge" };
export const Y03_COMPETITION: CompetitionScenario = {
  family: "sprint", routeVersion: 1, name: "Кэн", referenceTime: 45, calmerPace: 0.9,
  line: sprint.points, ...sprintGrid,
  playerSpawn: { x: 25.9, z: -153, heading: 0 }, rivalSpawn: { x: 34.1, z: -153, heading: 0 },
  gates: [
    gate(sprintGrid.playerStart, sprint, 0, 0.68, [sprintGrid.merge], { offset: -4.1, halfWidth: 3.65, probe: "nose" }),
    gate(sprintGrid.rivalStart, sprint, 0, 0.68, [sprintGrid.merge], { offset: 4.1, halfWidth: 3.65, probe: "nose" }),
    gate(sprintGrid.merge, sprint, 1, 0.67, ["y03-braking"]),
    gate("y03-braking", sprint, 6, 0.4, ["y03-warehouse"]),
    gate("y03-warehouse", sprint, 12, 0.46, ["y03-overtake"]),
    gate("y03-overtake", sprint, 17, 0.58, ["y03-finish"]),
    gate("y03-finish", sprint, 20, 0.68, [], { probe: "nose" }),
  ],
  rivalSpec: ken,
  sprint: { id: "y03-ken-v1", role: "sprint",
    speed: [20, 22, 16, 11, 12, 12, 12, 17, 16, 11, 12, 12, 12, 17, 21, 17, 14, 14, 16, 17, 17, 17],
    offset: [4.1, 4.1, 4, 2, 1, 0, -0.5, 0, 0, 1, 1, 0, -1, 0, 1, 2, 2, 2, 1, 1, 1, 1],
    overtakes: [{ from: 14, to: 18, offset: -4 }],
  },
};

const drift = [0, 0, -0.25, -0.34, -0.35, -0.36, -0.34, -0.29, -0.06, 0.21, 0.33, 0.34, 0.18, 0, 0];
const pace = [15, 15, 15, 14, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13];
const offset = [0, 0, 0, -1, -2, -2, -2, 0, 0, 1, 1, 1, 0, 0, 0];
export const Y05_COMPETITION: CompetitionScenario = {
  family: "tandem", routeVersion: 1, name: "Мика", roleTimeLimit: 60, calmerPace: 0.95,
  line: tandem.points, firstGates: ["y05-grid"], transition: "y05-diagonal", initialRole: "chase",
  playerSpawn: { x: 38, z: 81, heading: Math.PI / 2 }, rivalSpawn: { x: 30, z: 81, heading: Math.PI / 2 },
  gates: [
    gate("y05-grid", tandem, 0, 0.7, ["y05-a-in"], { probe: "nose" }),
    gate("y05-a-in", tandem, 2, 0.55, ["y05-a-clip"]),
    gate("y05-a-clip", tandem, 4, 0.55, ["y05-a-out"]),
    gate("y05-a-out", tandem, 6, 0.5, ["y05-diagonal"]),
    gate("y05-diagonal", tandem, 8, 0.43, ["y05-b-in"]),
    gate("y05-b-in", tandem, 9, 0.52, ["y05-b-clip"]),
    gate("y05-b-clip", tandem, 11, 0.6, ["y05-b-out"]),
    gate("y05-b-out", tandem, 12, 0.75, ["y05-finish"]),
    gate("y05-finish", tandem, 13, 0.77, [], { probe: "nose" }),
  ],
  arcs: [
    { entry: "y05-a-in", apex: "y05-a-clip", exit: "y05-a-out", sign: 1 },
    { entry: "y05-b-in", apex: "y05-b-clip", exit: "y05-b-out", sign: -1 },
  ],
  rivalSpec: mika,
  lead: { id: "y05-mika-v1-lead", role: "lead", speed: pace, drift, offset },
  chase: { id: "y05-mika-v1-chase", role: "chase", speed: pace.map(speed => speed + 1), drift, offset },
};

const finalGrid = { playerStart: "y06-player", rivalStart: "y06-ken", merge: "y06-merge" };
export const Y06_COMPETITION: CompetitionScenario = {
  family: "sprint", routeVersion: 1, name: "Кэн", referenceTime: 48, calmerPace: 0.9,
  line: [...finalStart.points, ...finalOutside.points.slice(1), ...finalCommon.points.slice(1)],
  alternativeLine: finalInside.points, ...finalGrid,
  playerSpawn: { x: -195, z: 14, heading: 0 }, rivalSpawn: { x: -187, z: 14, heading: 0 },
  gates: [
    gate(finalGrid.playerStart, finalStart, 0, 0.63, ["y06-fork"], { offset: -4, halfWidth: 3.7, probe: "nose" }),
    gate(finalGrid.rivalStart, finalStart, 0, 0.63, ["y06-fork"], { offset: 4, halfWidth: 3.7, probe: "nose" }),
    gate("y06-fork", finalStart, 1, 0.34, ["y06-inside", "y06-outside"]),
    gate("y06-inside", finalInside, 2, 0.57, [finalGrid.merge]),
    gate("y06-outside", finalOutside, 2, 0.63, [finalGrid.merge]),
    gate(finalGrid.merge, finalCommon, 1, 0.43, ["y06-shed"]),
    gate("y06-shed", finalCommon, 6, 0.57, ["y06-dock"]),
    gate("y06-dock", finalCommon, 12, 0.62, ["y06-finish"]),
    gate("y06-finish", finalCommon, 15, 0.67, [], { probe: "nose" }),
  ],
  rivalSpec: ken,
  sprint: { id: "y06-ken-v1", role: "sprint",
    speed: [19, 19, 16, 15, 15, 13, 15, 18, 17, 18, 15, 14, 17, 19, 16, 18, 17, 15, 16, 18, 21, 23, 24, 23, 22],
    offset: [4, 4, 3, 0, 0, 0, 0, 0, 1.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5],
    overtakes: [{ from: 18, to: 23, offset: -4 }],
  },
};

function competition(id: keyof typeof YOKOHAMA_RU, scenario: CompetitionScenario, trafficSeed: number): SeasonCard {
  const [title, description] = YOKOHAMA_RU[id];
  const story = id.startsWith("Y");
  const isSprint = scenario.family === "sprint";
  return { title, description, launch: story ? "story" : "rematch", rewardKey: story ? `story:${id}` : undefined, timeOfDay: "night",
    mission: { missionId: id, family: scenario.family, routeVersion: 1, rulesVersion: 1,
      rules: { prize: id === "Y06" ? 40000 : 20000, timeLimit: isSprint ? scenario.referenceTime * 2 : scenario.roleTimeLimit * 8, rival: scenario.name } },
    route: { mapId: "yokohama", spawn: scenario.playerSpawn, competition: scenario, trafficSeed, gates: scenario.gates,
      firstGates: isSprint ? [scenario.playerStart] : scenario.firstGates },
  };
}

export const YOKOHAMA_COMPETITIONS = [
  competition("Y03", Y03_COMPETITION, 865003),
  competition("Y05", Y05_COMPETITION, 865005),
  competition("Y06", Y06_COMPETITION, 865006),
];
export const YOKOHAMA_REMATCHES = [
  competition("RM-Y-SP", Y06_COMPETITION, 865206),
  competition("RM-Y-TD", Y05_COMPETITION, 865205),
];
