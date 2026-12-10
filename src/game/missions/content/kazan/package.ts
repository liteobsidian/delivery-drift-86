import { CHAPTERS } from "../manifest";
import type { CityPackage } from "../registry";
import { KAZAN_COMPETITIONS, KAZAN_REMATCHES } from "./competition";
import { KAZAN_DELIVERIES, KAZAN_FREE } from "./delivery";
import { KAZAN_LAYOUT } from "./layout";
import { KAZAN_RECIPIENTS, KAZAN_RU } from "./ru";

export const KAZAN_PACKAGE: CityPackage = {
  ...CHAPTERS[2],
  contentVersion: 1,
  layout: KAZAN_LAYOUT,
  text: KAZAN_RU,
  recipients: KAZAN_RECIPIENTS,
  storyCards: [...KAZAN_DELIVERIES, ...KAZAN_COMPETITIONS].sort((a, b) => a.mission.missionId.localeCompare(b.mission.missionId)),
  freeCards: KAZAN_FREE,
  rematchCards: KAZAN_REMATCHES,
};
