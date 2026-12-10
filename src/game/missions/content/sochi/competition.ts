import { PILOTS } from "../manifest";
import { SEASON_STARTER_CAR } from "../../../config";
import type { RoadPath } from "../../../map-layouts";
import type { CompetitionScenario } from "../../../race/scenario";
import type { SeasonCard } from "../../season-entry";
import { SOCHI_ROADS as roads, sochiGate as gate } from "./layout";
import { SOCHI_RU } from "./ru";

const sprint = roads.sprint;
const sprintScenario: CompetitionScenario = {
  family: "sprint", line: sprint.points, name: PILOTS.nika, routeVersion: 1, calmerPace: 0.88, referenceTime: 38,
  playerSpawn: { x: 102, z: -148, heading: Math.PI / 2 },
  rivalSpawn: { x: 102, z: -158, heading: Math.PI / 2 },
  rivalSpec: { ...SEASON_STARTER_CAR, color: 0x37bddb },
  playerStart: "s03-player", rivalStart: "s03-nika", merge: "s03-merge",
  gates: [
    gate("s03-player", sprint, 0, 0.64, ["s03-merge"], { offset: -5, halfWidth: 4.85, nose: true }),
    gate("s03-nika", sprint, 0, 0.64, ["s03-merge"], { offset: 5, halfWidth: 4.85, nose: true }),
    gate("s03-merge", sprint, 1, 0.66, ["s03-braking"]),
    gate("s03-braking", sprint, 6, 0.55, ["s03-descent"]),
    gate("s03-descent", sprint, 9, 0.62, ["s03-runout"]),
    gate("s03-runout", sprint, 11, 0.63, ["s03-finish"]),
    gate("s03-finish", sprint, 13, 0.64, [], { nose: true }),
  ],
  sprint: { id: "s03-nika-v1", role: "sprint",
    speed: [15, 17, 15, 13, 12, 14, 14, 12, 12, 13, 15, 16, 20, 23, 23],
    offset: [5, 5, 2, 0, 0, 0.5, 1, 0.5, 0, 0, 1, 1, 1, 1, 1],
    overtakes: [{ from: 10, to: 13, offset: -4 }],
  },
};

function tandem(id: "s05" | "s06", road: RoadPath, rival: typeof PILOTS.nika | typeof PILOTS.kirill, chaseFirst: boolean): CompetitionScenario {
  const final = id === "s06";
  const name = (part: string) => `${id}-${part}`;
  const arcs = [
    { entry: name("arc-a-entry"), apex: name("arc-a-apex"), exit: name("arc-a-exit"), sign: final ? -1 as const : 1 as const },
    { entry: name("arc-b-entry"), apex: name("arc-b-apex"), exit: name("arc-b-exit"), sign: final ? 1 as const : -1 as const },
  ];
  const [a, b] = arcs;
  const transition = name("transition");
  const segments = final ? [2, 4, 6, 7, 8, 9, 11, 14] : [2, 4, 6, 7, 8, 10, 11, 13];
  const gates = [
    gate(name("grid"), road, 0, 0.76, [a.entry], { nose: true }),
    gate(a.entry, road, segments[0], 0.30, [a.apex]),
    gate(a.apex, road, segments[1], 0.47, [a.exit]),
    gate(a.exit, road, segments[2], 0.68, [transition]),
    gate(transition, road, segments[3], 0.42, [b.entry]),
    gate(b.entry, road, segments[4], final ? 0.35 : 0.68, [b.apex]),
    gate(b.apex, road, segments[5], 0.53, [b.exit], final ? {} : { halfWidth: 7 }),
    gate(b.exit, road, segments[6], 0.79, [name("finish")]),
    gate(name("finish"), road, segments[7], 0.43, [], { nose: true }),
  ];
  const drift = final
    ? [0, 0, 0.3, 0.34, 0.34, 0.32, 0.28, 0, -0.29, -0.34, -0.35, -0.29, 0, 0, 0, 0]
    : [0, 0, -0.31, -0.34, -0.34, -0.32, -0.3, 0, 0.25, 0.31, 0.33, 0.29, 0.07, 0, 0];
  const speed = final
    ? [14, 14, 14, 13, 13, 13, 13, 13, 12, 12, 12, 13, 14, 15, 15, 15]
    : [14, 14, 14, 13, 13, 13, 13, 13, 12, 12, 12, 12, 13, 14, 15];
  const offsets = speed.map((_, i) => (i >= 3 && i <= 6 ? -1.5 : i >= 8 && i <= 11 ? 1.2 : 0) * (final ? -1 : 1));
  const start = road.points[0];
  return {
    family: "tandem", line: road.points, playerSpawn: { x: start.x + 10, z: start.z, heading: Math.PI / 2, elevation: road.elevations![0] },
    rivalSpawn: { ...start, heading: Math.PI / 2, elevation: road.elevations![0] },
    rivalSpec: { ...SEASON_STARTER_CAR, color: final ? 0xffc248 : 0x37bddb },
    name: rival, initialRole: chaseFirst ? "chase" : "lead", routeVersion: 1, calmerPace: 0.94,
    firstGates: [name("grid")], roleTimeLimit: 52, gates, arcs, transition,
    lead: { id: `${id}-lead-v1`, role: "lead", speed, drift, offset: offsets },
    chase: { id: `${id}-chase-v1`, role: "chase", speed: speed.map(value => value + 1),
      drift: drift.map((angle, index) => angle * (final ? 0.95 : index >= 7 ? 0.73 : 0.93)), offset: offsets },
  };
}

function card(id: string, seed: number, scenario: CompetitionScenario): SeasonCard {
  const [title, description] = SOCHI_RU[id];
  const rematch = id.startsWith("RM-");
  return {
    title, description, launch: rematch ? "rematch" : "story", rewardKey: rematch ? undefined : `story:${id}`, timeOfDay: "night",
    mission: { missionId: id, family: scenario.family, routeVersion: scenario.routeVersion, rulesVersion: 1,
      rules: { prize: id === "S06" ? 18000 : 9000, rival: scenario.name, timeLimit: scenario.family === "sprint" ? scenario.referenceTime * 2 : scenario.roleTimeLimit * 8 } },
    route: { mapId: "sochi", spawn: scenario.playerSpawn, competition: scenario, trafficSeed: seed, gates: scenario.gates,
      firstGates: scenario.family === "sprint" ? [scenario.playerStart] : scenario.firstGates },
  };
}

const shelf = tandem("s05", roads.shelf, PILOTS.nika, false);
const finale = tandem("s06", roads.final, PILOTS.kirill, true);
export const SOCHI_COMPETITIONS = [card("S03", 862003, sprintScenario), card("S05", 862005, shelf), card("S06", 862006, finale)];
export const SOCHI_REMATCHES = [card("RM-S-SP", 862201, sprintScenario), card("RM-S-TD", 862202, finale)];
