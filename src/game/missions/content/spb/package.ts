import { CHAPTERS } from "../manifest";
import type { CityPackage } from "../registry";
import { SPB_COMPETITIONS, SPB_REMATCHES } from "./competition";
import { SPB_DELIVERIES, SPB_FREE } from "./delivery";
import { SPB_LAYOUT } from "./layout";
import { SPB_RECIPIENTS, SPB_RU } from "./ru";

export const SPB_PACKAGE: CityPackage = {
  ...CHAPTERS[3], contentVersion: 1, layout: SPB_LAYOUT, text: SPB_RU, recipients: SPB_RECIPIENTS,
  storyCards: [...SPB_DELIVERIES, ...SPB_COMPETITIONS].sort((a, b) => a.mission.missionId.localeCompare(b.mission.missionId)),
  freeCards: SPB_FREE,
  rematchCards: SPB_REMATCHES,
};
