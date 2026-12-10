import { PILOTS } from "../manifest";
import { SEASON_STARTER_CAR } from "../../../config";
import type { SeasonCard } from "../../season-entry";
import type { CompetitionScenario } from "../../../race/scenario";
import { gate, interchangeStart, interchangeWide, interchangeInner, interchangeFinish, nightSprint, tandem } from "./layout";
import { KAZAN_RU } from "./ru";

const q03Gates = [
  gate("q03-player", interchangeStart, 0, 0.62, ["q03-split"], { offset: -4, halfWidth: 3.8, probe: "nose" }),
  gate("q03-rival", interchangeStart, 0, 0.62, ["q03-split"], { offset: 4, halfWidth: 3.8, probe: "nose" }),
  gate("q03-split", interchangeStart, 1, 0.2, ["q03-wide", "q03-inner"]),
  gate("q03-wide", interchangeWide, 2, 0.45, ["q03-join"]),
  gate("q03-inner", interchangeInner, 2, 0.55, ["q03-join"]),
  gate("q03-join", interchangeFinish, 1, 0.29, ["q03-finish"]),
  gate("q03-finish", interchangeFinish, 4, 0.5, [], { probe: "nose" }),
];

const rustam = { ...SEASON_STARTER_CAR, color: 0xe7ddd0 };
const kirill = { ...SEASON_STARTER_CAR, color: 0xf0b346 };
export const Q03_COMPETITION: CompetitionScenario = {
  family: "sprint", routeVersion: 1, name: PILOTS.rustam, referenceTime: 32, calmerPace: 0.9,
  line: [...interchangeStart.points, ...interchangeWide.points.slice(1), ...interchangeFinish.points.slice(1)],
  alternativeLine: interchangeInner.points,
  gates: q03Gates,
  playerSpawn: { x: -29, z: -107, heading: Math.PI / 2 }, rivalSpawn: { x: -29, z: -115, heading: Math.PI / 2 },
  playerStart: "q03-player", rivalStart: "q03-rival", merge: "q03-join",
  rivalSpec: rustam,
  sprint: { id: "q03-rustam-v1", role: "sprint",
    speed: [13, 14, 10.5, 11, 12, 12, 14, 13, 13, 13, 10, 10.5, 11],
    offset: [4, 4, 3.3, 0, 0, 0, 0, 1, 2.8, 2.8, 2.8, 2.8, 2.8],
    overtakes: [{ from: 11, to: 12, offset: 4 }] },
};

const q05Arcs = [
  { entry: "q05-in-one", apex: "q05-clip-one", exit: "q05-out-one", sign: 1 as const },
  { entry: "q05-in-two", apex: "q05-clip-two", exit: "q05-out-two", sign: -1 as const },
];
const q05Gates = [
  gate("q05-grid", tandem, 0, 0.7, ["q05-in-one"], { probe: "nose" }),
  gate("q05-in-one", tandem, 2, 0.48, ["q05-clip-one"]),
  gate("q05-clip-one", tandem, 4, 0.5, ["q05-out-one"]),
  gate("q05-out-one", tandem, 6, 0.56, ["q05-diagonal"]),
  gate("q05-diagonal", tandem, 8, 0.4, ["q05-in-two"]),
  gate("q05-in-two", tandem, 9, 0.55, ["q05-clip-two"]),
  gate("q05-clip-two", tandem, 11, 0.62, ["q05-out-two"]),
  gate("q05-out-two", tandem, 13, 0.36, ["q05-finish"]),
  gate("q05-finish", tandem, 14, 0.40, [], { probe: "nose" }),
];
const pace = [14, 15, 14, 13, 12, 12, 12, 13, 13, 12, 12, 12, 13, 13, 14, 15];
const offset = [0, 0, 0, -0.5, -1.5, -1.5, -1, 0, 0, 1, 2.9, 3.2, 2.5, 1.3, 0, 0];
const drift = [0, 0, -0.22, -0.26, -0.32, -0.32, -0.28, -0.10, 0.04, 0.21, 0.31, 0.31, 0.28, 0.14, 0, 0];
export const Q05_COMPETITION: CompetitionScenario = {
  family: "tandem", routeVersion: 1, name: PILOTS.rustam, roleTimeLimit: 52, calmerPace: 0.95,
  line: tandem.points, gates: q05Gates, firstGates: ["q05-grid"], transition: "q05-diagonal", arcs: q05Arcs,
  playerSpawn: { x: 9, z: 73, heading: Math.PI / 2 }, rivalSpawn: { x: -0.5, z: 73, heading: Math.PI / 2 },
  rivalSpec: rustam,
  lead: { id: "q05-rustam-v1-lead", role: "lead", speed: pace, offset, drift },
  chase: { id: "q05-rustam-v1-chase", role: "chase", speed: pace.map(value => value + 1), offset, drift },
};

const q06Gates = [
  gate("q06-player", nightSprint, 0, 0.83, ["q06-merge"], { offset: -4, halfWidth: 3.8, probe: "nose" }),
  gate("q06-rival", nightSprint, 0, 0.83, ["q06-merge"], { offset: 4, halfWidth: 3.8, probe: "nose" }),
  gate("q06-merge", nightSprint, 3, 0.72, ["q06-brake"]),
  gate("q06-brake", nightSprint, 8, 0.62, ["q06-exit"]),
  gate("q06-exit", nightSprint, 16, 0.60, ["q06-finish"]),
  gate("q06-finish", nightSprint, 22, 0.53, [], { probe: "nose" }),
];
export const Q06_COMPETITION: CompetitionScenario = {
  family: "sprint", routeVersion: 1, name: PILOTS.kirill, referenceTime: 46, calmerPace: 0.9,
  line: nightSprint.points, gates: q06Gates,
  playerSpawn: { x: 158, z: 155, heading: Math.PI }, rivalSpawn: { x: 150, z: 155, heading: Math.PI },
  playerStart: "q06-player", rivalStart: "q06-rival", merge: "q06-merge", rivalSpec: kirill,
  sprint: { id: "q06-kirill-v1", role: "sprint",
    speed: [14, 17, 19, 16, 14, 11, 11, 13, 17, 16, 14, 15, 17, 18, 15, 16, 16, 15, 14, 14, 17, 20, 20, 20],
    offset: [4, 4, 3, 2, 1, 1, 0.8, 0.8, 1, 1, 0.5, 0, 0.5, 1, 1, 1, 1, 1.5, 2, 2.4, 2.9, 2.9, 2.9, 2.9],
    overtakes: [{ from: 20, to: 23, offset: -3.2 }] },
};

function competition(id: keyof typeof KAZAN_RU, scenario: CompetitionScenario, trafficSeed: number): SeasonCard {
  const [title, description] = KAZAN_RU[id];
  const story = id.startsWith("Q");
  const sprint = scenario.family === "sprint";
  const prize = story ? (id === "Q06" ? 24000 : 12000) : 7500;
  return {
    title, description, launch: story ? "story" : "rematch", rewardKey: story ? `story:${id}` : undefined, timeOfDay: "night",
    mission: { missionId: id, family: scenario.family, routeVersion: scenario.routeVersion, rulesVersion: 1,
      rules: { timeLimit: sprint ? scenario.referenceTime * 2 : scenario.roleTimeLimit * 8, prize, rival: scenario.name } },
    route: { mapId: "kazan", spawn: scenario.playerSpawn, competition: scenario, gates: scenario.gates,
      firstGates: sprint ? [scenario.playerStart] : scenario.firstGates, trafficSeed },
  };
}

export const KAZAN_COMPETITIONS = [
  competition("Q03", Q03_COMPETITION, 863003),
  competition("Q05", Q05_COMPETITION, 863005),
  competition("Q06", Q06_COMPETITION, 863006),
];

export const KAZAN_REMATCHES = [
  competition("RM-Q-SP", Q06_COMPETITION, 863206),
  competition("RM-Q-TD", Q05_COMPETITION, 863205),
];
