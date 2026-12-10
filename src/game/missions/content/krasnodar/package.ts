import type { SeasonCard } from "../../season-entry";
import { CHAPTERS } from "../manifest";
import { K03_COMPETITION, K05_COMPETITION, K06_COMPETITION, type CompetitionScenario } from "./competition";
import { KRASNODAR_DELIVERIES, KRASNODAR_FREE } from "./delivery";
import { KRASNODAR_LAYOUT } from "./layout";
import { KRASNODAR_RECIPIENTS, KRASNODAR_RU } from "./ru";

function competition(id: "K03" | "K05" | "K06", scenario: CompetitionScenario): SeasonCard {
  const [title, description] = KRASNODAR_RU[id];
  const sprint = scenario.family === "sprint";
  return {
    title, description, launch: "story", rewardKey: `story:${id}`, timeOfDay: "night",
    mission: { missionId: id, family: scenario.family, routeVersion: scenario.routeVersion, rulesVersion: 1,
      rules: { timeLimit: sprint ? scenario.referenceTime * 2 : scenario.roleTimeLimit * 8, prize: id === "K06" ? 12000 : 6000, rival: scenario.name } },
    route: { mapId: "krasnodar", spawn: scenario.playerSpawn, competition: scenario, gates: scenario.gates,
      firstGates: sprint ? [scenario.playerStart] : scenario.firstGates, trafficSeed: 861000 + Number(id.slice(1)) },
  };
}

function rematch(id: "RM-K-SP" | "RM-K-TD", card: SeasonCard): SeasonCard {
  const [title, description] = KRASNODAR_RU[id];
  const scenario = card.route.competition;
  const route = scenario?.family === "tandem"
    ? { ...card.route, competition: { ...scenario, clubTarget: undefined } }
    : card.route;
  return { ...card, title, description, route, mission: { ...card.mission, missionId: id }, launch: "rematch", rewardKey: undefined };
}

const [k01, k02, k04] = KRASNODAR_DELIVERIES;
const k03 = competition("K03", K03_COMPETITION);
const k05 = competition("K05", K05_COMPETITION);
const k06 = competition("K06", K06_COMPETITION);

export const KRASNODAR_PACKAGE = {
  ...CHAPTERS[0],
  contentVersion: 1,
  layout: KRASNODAR_LAYOUT,
  text: KRASNODAR_RU,
  recipients: KRASNODAR_RECIPIENTS,
  storyCards: [k01, k02, k03, k04, k05, k06],
  freeCards: KRASNODAR_FREE,
  rematchCards: [rematch("RM-K-SP", k06), rematch("RM-K-TD", k05)],
};
