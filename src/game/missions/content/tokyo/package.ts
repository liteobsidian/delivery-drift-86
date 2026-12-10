import { CHAPTERS } from "../manifest";
import type { CityPackage } from "../registry";
import { TOKYO_COMPETITIONS, TOKYO_REMATCHES } from "./competition";
import { TOKYO_DELIVERIES, TOKYO_FREE } from "./delivery";
import { TOKYO_LAYOUT } from "./layout";
import { TOKYO_RECIPIENTS, TOKYO_RU } from "./ru";

export const TOKYO_PACKAGE: CityPackage = {
  ...CHAPTERS[5], contentVersion: 1, layout: TOKYO_LAYOUT, text: TOKYO_RU, recipients: TOKYO_RECIPIENTS,
  storyCards: [...TOKYO_DELIVERIES, ...TOKYO_COMPETITIONS].sort((a, b) => a.mission.missionId.localeCompare(b.mission.missionId)),
  freeCards: TOKYO_FREE,
  rematchCards: TOKYO_REMATCHES,
};
