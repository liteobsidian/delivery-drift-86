import { PILOTS } from "../manifest";
import { SEASON_STARTER_CAR } from "../../../config";
import type { RoadPath } from "../../../map-layouts";
import type { CompetitionScenario } from "../../../race/scenario";
import type { SeasonCard } from "../../season-entry";
import { SPB_ROADS as roads, spbGate as gate } from "./layout";
import { SPB_RU } from "./ru";

const sprint = roads.sprint;
const sprintScenario: CompetitionScenario = {
  family: "sprint", line: sprint.points, name: PILOTS.vera, routeVersion: 1, calmerPace: 0.88, referenceTime: 40,
  playerSpawn: { x: -216, z: -159, heading: 0 }, rivalSpawn: { x: -206, z: -159, heading: 0 },
  rivalSpec: { ...SEASON_STARTER_CAR, color: 0x879bd4 },
  playerStart: "p03-start-player", rivalStart: "p03-start-vera", merge: "p03-merge",
  gates: [
    gate("p03-start-player", sprint, 0, 0.62, ["p03-merge"], { offset: -5, halfWidth: 4.7, nose: true }),
    gate("p03-start-vera", sprint, 0, 0.62, ["p03-merge"], { offset: 5, halfWidth: 4.7, nose: true }),
    gate("p03-merge", sprint, 1, 0.72, ["p03-waterline"]),
    gate("p03-waterline", sprint, 5, 0.44, ["p03-second-turn"]),
    gate("p03-second-turn", sprint, 9, 0.63, ["p03-finish"]),
    gate("p03-finish", sprint, 13, 0.58, [], { nose: true }),
  ],
  sprint: { id: "p03-vera-v1", role: "sprint",
    speed: [16, 20, 20, 13, 11, 12, 12, 14, 17, 14, 13, 14, 18, 24, 25],
    offset: [5, 5, 2, -2.2, -4.5, -4.2, -1.5, 1.15, 1.25, 1.5, 0, 0.4, 0.6, 2, 2],
    overtakes: [{ from: 11, to: 14, offset: -4 }],
  },
};

function pair(id: "p05" | "p06", road: RoadPath): CompetitionScenario {
  const final = id === "p06";
  const name = (part: string) => `${id}-${part}`;
  const arcs = [
    { entry: name("arc-a-entry"), apex: name("arc-a-apex"), exit: name("arc-a-exit"), sign: final ? -1 as const : 1 as const },
    { entry: name("arc-b-entry"), apex: name("arc-b-apex"), exit: name("arc-b-exit"), sign: final ? 1 as const : -1 as const },
  ];
  const [a, b] = arcs;
  const transition = name("transition");
  const gates = [
    gate(name("grid"), road, 0, 0.72, [a.entry], { nose: true }),
    gate(a.entry, road, 2, 0.30, [a.apex]),
    gate(a.apex, road, 4, 0.47, [a.exit]),
    gate(a.exit, road, 6, 0.66, [transition]),
    gate(transition, road, 7, 0.42, [b.entry]),
    gate(b.entry, road, 8, final ? 0.35 : 0.68, [b.apex]),
    gate(b.apex, road, final ? 9 : 10, 0.53, [b.exit], { halfWidth: 7.6 }),
    gate(b.exit, road, 11, 0.78, [name("finish")]),
    gate(name("finish"), road, final ? 14 : 13, 0.51, [], { nose: true }),
  ];
  const drift = final
    ? [0, 0, 0.32, 0.34, 0.35, 0.30, 0.28, 0, -0.31, -0.35, -0.34, -0.29, -0.08, 0, 0, 0]
    : [0, 0, -0.31, -0.34, -0.34, -0.32, -0.3, 0, 0.25, 0.31, 0.33, 0.29, 0.08, 0, 0];
  const speed = final
    ? [14, 14, 14, 13, 12, 12, 13, 13, 12, 12, 12, 12, 14, 15, 16, 16]
    : [14, 14, 14, 13, 13, 13, 13, 13, 12, 12, 12, 12, 13, 14, 15];
  const offsets = speed.map((_, i) => (i >= 3 && i <= 6 ? -1.65 : i >= 8 && i <= 11 ? 1.5 : 0) * (final ? -1 : 1));
  const start = road.points[0];
  return { family: "tandem", line: road.points, playerSpawn: { x: start.x + 10, z: start.z, heading: Math.PI / 2, elevation: road.elevations![0] },
    rivalSpawn: { ...start, heading: Math.PI / 2, elevation: road.elevations![0] }, name: final ? PILOTS.kirill : PILOTS.vera, routeVersion: 1,
    calmerPace: 0.94, rivalSpec: { ...SEASON_STARTER_CAR, color: final ? 0xffc248 : 0x879bd4 },
    firstGates: [name("grid")], roleTimeLimit: 52, gates, arcs, transition,
    lead: { id: `${id}-lead-v1`, role: "lead", speed, drift, offset: offsets },
    chase: { id: `${id}-chase-v1`, role: "chase", speed: speed.map((value, index) => value + (index >= 7 && index <= 12 ? 0.1 : 0.75)), offset: offsets,
      drift: drift.map((angle, index) => angle * (final ? index >= 7 ? 0.68 : 0.91 : index >= 7 ? 0.66 : 0.90)) },
  };
}

function card(id: string, seed: number, scenario: CompetitionScenario): SeasonCard {
  const [title, description] = SPB_RU[id];
  const rematch = id.startsWith("RM-");
  const finale = id === "P06";
  return { title, description, launch: rematch ? "rematch" : "story", rewardKey: rematch ? undefined : `story:${id}`, timeOfDay: "night",
    mission: { missionId: id, family: scenario.family, routeVersion: scenario.routeVersion, rulesVersion: 1,
      rules: { prize: finale ? 32000 : 16000, rival: scenario.name,
        timeLimit: scenario.family === "sprint" ? scenario.referenceTime * 2 : scenario.roleTimeLimit * 8,
        clubCover: finale ? "Билеты, перевозка ВАЗ‑2107 и аренда бокса в Ёкохаме" : undefined } },
    route: { mapId: "spb", spawn: scenario.playerSpawn, competition: scenario, trafficSeed: seed, gates: scenario.gates,
      firstGates: scenario.family === "sprint" ? [scenario.playerStart] : scenario.firstGates },
  };
}

const tandem = pair("p05", roads.tandem), final = pair("p06", roads.final);
export const SPB_COMPETITIONS = [card("P03", 864003, sprintScenario), card("P05", 864005, tandem), card("P06", 864006, final)];
export const SPB_REMATCHES = [card("RM-P-SP", 864201, sprintScenario), card("RM-P-TD", 864202, final)];
