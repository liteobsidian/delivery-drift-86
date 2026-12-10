import { CHAPTERS } from "../manifest";
import type { CityPackage } from "../registry";
import { YOKOHAMA_COMPETITIONS, YOKOHAMA_REMATCHES } from "./competition";
import { YOKOHAMA_DELIVERIES, YOKOHAMA_FREE } from "./delivery";
import { YOKOHAMA_LAYOUT } from "./layout";
import { YOKOHAMA_RECIPIENTS, YOKOHAMA_RU } from "./ru";

export const YOKOHAMA_PACKAGE: CityPackage = {
  ...CHAPTERS[4], contentVersion: 1, layout: YOKOHAMA_LAYOUT, text: YOKOHAMA_RU, recipients: YOKOHAMA_RECIPIENTS,
  storyCards: [...YOKOHAMA_DELIVERIES, ...YOKOHAMA_COMPETITIONS].sort((a, b) => a.mission.missionId.localeCompare(b.mission.missionId)),
  freeCards: YOKOHAMA_FREE,
  rematchCards: YOKOHAMA_REMATCHES,
};
