import { CHAPTERS } from "../manifest";
import type { CityPackage } from "../registry";
import { SOCHI_COMPETITIONS, SOCHI_REMATCHES } from "./competition";
import { SOCHI_DELIVERIES, SOCHI_FREE } from "./delivery";
import { SOCHI_LAYOUT } from "./layout";
import { SOCHI_RECIPIENTS, SOCHI_RU } from "./ru";

export const SOCHI_PACKAGE: CityPackage = {
  ...CHAPTERS[1], contentVersion: 1, layout: SOCHI_LAYOUT, text: SOCHI_RU, recipients: SOCHI_RECIPIENTS,
  storyCards: [...SOCHI_DELIVERIES, ...SOCHI_COMPETITIONS].sort((a, b) => a.mission.missionId.localeCompare(b.mission.missionId)),
  freeCards: SOCHI_FREE,
  rematchCards: SOCHI_REMATCHES,
};
