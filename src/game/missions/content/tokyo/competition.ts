import { PILOTS } from "../manifest";
import { SEASON_STARTER_CAR, STARTER_CAR } from "../../../config";
import type { CompetitionScenario } from "../../../race/scenario";
import type { SeasonCard } from "../../season-entry";
import { club, gate, neon, ringFinish, ringGrid, ringInner, ringOuter } from "./layout";
import { TOKYO_RU } from "./ru";

const kirill = { ...SEASON_STARTER_CAR, color: 0xf0b346 };
const mika = { ...STARTER_CAR, color: 0x7dc7df };

const sprintGates = [
  gate("t03-grid-player", ringGrid, 0, 0.69, ["t03-split"], { offset: 4, halfWidth: 3.8, probe: "nose" }),
  gate("t03-grid-rival", ringGrid, 0, 0.69, ["t03-split"], { offset: -4, halfWidth: 3.8, probe: "nose" }),
  gate("t03-split", ringGrid, 1, 0.55, ["t03-outer", "t03-inner"]),
  gate("t03-inner", ringInner, 2, 0.55, ["t03-merge"]),
  gate("t03-outer", ringOuter, 3, 0.55, ["t03-merge"]),
  gate("t03-merge", ringFinish, 2, 0.59, ["t03-finish"]),
  gate("t03-finish", ringFinish, 7, 0.56, [], { probe: "nose" }),
];
export const T03_COMPETITION: CompetitionScenario = {
  family: "sprint", routeVersion: 1, name: PILOTS.kirill, referenceTime: 43, calmerPace: 0.88,
  line: [...ringGrid.points, ...ringOuter.points.slice(1), ...ringFinish.points.slice(1)],
  alternativeLine: ringInner.points, gates: sprintGates, playerStart: "t03-grid-player", rivalStart: "t03-grid-rival",
  playerSpawn: { x: 80, z: 29, heading: 0 }, rivalSpawn: { x: 72, z: 29, heading: 0 }, merge: "t03-merge",
  rivalSpec: kirill,
  sprint: { id: "t03-kirill-v1", role: "sprint",
    speed: [15, 17, 15, 14, 14, 13, 14, 15, 13, 14, 14, 15, 14, 15, 14, 18, 19, 20],
    offset: [-4, -4, -3, -1, 0, 0, 0, 0, 0, -0.5, -0.5, -1, -1, -0.5, 0, 0, -0.4, -0.8],
    overtakes: [{ from: 14, to: 17, offset: 4.6 }] },
};

const t05Arcs = [
  { entry: "t05-in-one", apex: "t05-apex-one", exit: "t05-out-one", sign: 1 as const },
  { entry: "t05-in-two", apex: "t05-apex-two", exit: "t05-out-two", sign: -1 as const },
];
const t05Gates = [
  gate("t05-grid", club, 0, 0.68, ["t05-in-one"], { probe: "nose" }),
  gate("t05-in-one", club, 2, 0.48, ["t05-apex-one"]),
  gate("t05-apex-one", club, 4, 0.49, ["t05-out-one"]),
  gate("t05-out-one", club, 6, 0.58, ["t05-diagonal"]),
  gate("t05-diagonal", club, 8, 0.48, ["t05-in-two"]),
  gate("t05-in-two", club, 9, 0.62, ["t05-apex-two"]),
  gate("t05-apex-two", club, 11, 0.60, ["t05-out-two"]),
  gate("t05-out-two", club, 13, 0.38, ["t05-finish"]),
  gate("t05-finish", club, 14, 0.57, [], { probe: "nose" }),
];
const t05Pace = [14, 15, 14, 13, 12, 12, 12, 13, 13, 12, 12, 12, 13, 13, 14, 15];
const t05Offset = [0, 0, 0, -0.5, -1.5, -1.5, -1, 0, 0, 1, 2.9, 3.2, 2.5, 1.3, 0, 0];
const t05Angle = [0, 0, -0.22, -0.26, -0.32, -0.32, -0.28, -0.10, 0.04, 0.21, 0.31, 0.31, 0.28, 0.14, 0, 0];
export const T05_COMPETITION: CompetitionScenario = {
  family: "tandem", routeVersion: 1, name: PILOTS.kirill, roleTimeLimit: 60, calmerPace: 0.95,
  line: club.points, gates: t05Gates, firstGates: ["t05-grid"], transition: "t05-diagonal", arcs: t05Arcs,
  playerSpawn: { x: -103, z: 31, heading: Math.PI / 2 }, rivalSpawn: { x: -112.5, z: 31, heading: Math.PI / 2 },
  rivalSpec: kirill,
  lead: { id: "t05-kirill-v1-lead", role: "lead", speed: t05Pace, offset: t05Offset, drift: t05Angle },
  chase: { id: "t05-kirill-v1-chase", role: "chase", speed: t05Pace.map(value => value + 1), offset: t05Offset, drift: t05Angle },
};

const t06Arcs = [
  { entry: "t06-neon-in", apex: "t06-neon-apex", exit: "t06-neon-out", sign: 1 as const },
  { entry: "t06-return-in", apex: "t06-return-apex", exit: "t06-return-out", sign: -1 as const },
];
const t06Gates = [
  gate("t06-grid", neon, 0, 0.42, ["t06-left-line", "t06-right-line"], { probe: "nose" }),
  gate("t06-left-line", neon, 1, 0.13, ["t06-neon-in"], { offset: -5.2, halfWidth: 4.4 }),
  gate("t06-right-line", neon, 1, 0.13, ["t06-neon-in"], { offset: 5.2, halfWidth: 4.4 }),
  gate("t06-neon-in", neon, 2, 0.38, ["t06-neon-apex"]),
  gate("t06-neon-apex", neon, 4, 0.55, ["t06-neon-out"]),
  gate("t06-neon-out", neon, 6, 0.60, ["t06-transition"]),
  gate("t06-transition", neon, 8, 0.48, ["t06-return-in"]),
  gate("t06-return-in", neon, 9, 0.55, ["t06-return-apex"]),
  gate("t06-return-apex", neon, 11, 0.60, ["t06-return-out"]),
  gate("t06-return-out", neon, 13, 0.42, ["t06-finish"]),
  gate("t06-finish", neon, 14, 0.50, [], { probe: "nose" }),
];
const t06Pace = [16, 16, 15, 14, 13, 13, 13, 14, 15, 14, 13, 12, 12, 14, 15, 16];
const t06Offset = [4.1, 4.1, 2.9, 0, -1.5, -1.5, -1.3, 0, 0.4, 1.3, 2.6, 2.7, 2, 1.1, 0, 0];
const t06Angles = [0, 0, -0.24, -0.28, -0.32, -0.32, -0.31, -0.12, 0, 0.22, 0.30, 0.32, 0.28, 0.19, 0, 0];
export const T06_COMPETITION: CompetitionScenario = {
  family: "tandem", routeVersion: 1, name: "Мика", roleTimeLimit: 68, calmerPace: 0.95,
  line: neon.points, gates: t06Gates, firstGates: ["t06-grid"], transition: "t06-transition", arcs: t06Arcs,
  playerSpawn: { x: -14.1, z: -39, heading: Math.PI }, rivalSpawn: { x: -14.1, z: -28, heading: Math.PI },
  rivalSpec: mika,
  lead: { id: "t06-mika-v1-lead", role: "lead", speed: t06Pace, offset: t06Offset, drift: t06Angles },
  chase: { id: "t06-mika-v1-chase", role: "chase", speed: t06Pace.map(value => value + 1.2), offset: t06Offset, drift: t06Angles },
};

function competition(id: keyof typeof TOKYO_RU, scenario: CompetitionScenario, trafficSeed: number): SeasonCard {
  const [title, description] = TOKYO_RU[id];
  const story = id.startsWith("T");
  const sprint = scenario.family === "sprint";
  return {
    title, description, launch: story ? "story" : "rematch", rewardKey: story ? `story:${id}` : undefined, timeOfDay: "night",
    mission: { missionId: id, family: scenario.family, routeVersion: scenario.routeVersion, rulesVersion: 1,
      rules: { timeLimit: sprint ? scenario.referenceTime * 2 : scenario.roleTimeLimit * 8,
        prize: id === "T06" ? 50000 : 25000, rival: scenario.name } },
    route: { mapId: "tokyo", spawn: scenario.playerSpawn, competition: scenario, gates: scenario.gates,
      firstGates: sprint ? [scenario.playerStart] : scenario.firstGates, trafficSeed },
  };
}

export const TOKYO_COMPETITIONS = [
  competition("T03", T03_COMPETITION, 866003),
  competition("T05", T05_COMPETITION, 866005),
  competition("T06", T06_COMPETITION, 866006),
];
export const TOKYO_REMATCHES = [
  competition("RM-T-SP", T03_COMPETITION, 866203),
  competition("RM-T-TD", T06_COMPETITION, 866206),
];
