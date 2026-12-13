import { STARTER_CAR_ID } from "../../garage/catalog";
import type { AttemptAssistance, RunPlan } from "../types";
import type { SeasonCard } from "../season-entry";
import { hasArrived } from "../campaign";
import type { SeasonProfile } from "../../profile/model";
import { FREE_TEMPLATES, type FreeOffer } from "./free";
import { CHAPTERS, type CityId } from "./manifest";
import { REMATCHES } from "./rematches";
import type { CityLayout } from "../../map-layouts";
import { KRASNODAR_PACKAGE } from "./krasnodar/package";
import { SOCHI_PACKAGE } from "./sochi/package";
import { KAZAN_PACKAGE } from "./kazan/package";
import { SPB_PACKAGE } from "./spb/package";
import { YOKOHAMA_PACKAGE } from "./yokohama/package";
import { TOKYO_PACKAGE } from "./tokyo/package";

export type CityPackage = typeof CHAPTERS[number] & {
  contentVersion: number;
  layout: CityLayout;
  recipients: Readonly<Record<string, string>>;
  text: Readonly<Record<string, readonly [string, string]>>;
  storyCards: readonly SeasonCard[];
  freeCards: readonly SeasonCard[];
  rematchCards: readonly SeasonCard[];
};

export const PUBLISHED_CONTENT: readonly CityPackage[] = [
  KRASNODAR_PACKAGE, SOCHI_PACKAGE, KAZAN_PACKAGE, SPB_PACKAGE, YOKOHAMA_PACKAGE, TOKYO_PACKAGE,
];

export function publishedCity(mapId: SeasonCard["route"]["mapId"]): CityPackage | undefined {
  return PUBLISHED_CONTENT.find(city => city.cityId === mapId);
}

const ALL_STORY = new Map(PUBLISHED_CONTENT.flatMap(city => city.storyCards.map(card => [card.mission.missionId, card] as const)));
const ALL_FREE = new Map(PUBLISHED_CONTENT.flatMap(city => city.freeCards.map(card => [card.mission.missionId, card] as const)));
const ALL_REMATCH = new Map(PUBLISHED_CONTENT.flatMap(city => city.rematchCards.map(card => [card.mission.missionId, card] as const)));

export async function loadCityContent(cityId: CityId): Promise<CityPackage | undefined> {
  return publishedCity(cityId);
}

export function getStoryCard(id: string, launch: "story" | "archive" | "practice" = "story"): SeasonCard | undefined {
  const card = ALL_STORY.get(id);
  return card && { ...card, launch, rewardKey: launch === "story" ? card.rewardKey : undefined };
}

// An insured bakery shift shares the route, never K01 progress, claims or personal tuning.
export const RENTAL_PAY = 2500;
export function rentalCard(): SeasonCard {
  const bakery = ALL_STORY.get("K01")!;
  const { mission } = bakery;
  if (mission.family !== "delivery") throw new Error("Missing bakery route");
  return {
    ...bakery, launch: "rental", rewardKey: undefined,
    title: "Подмена в пекарне",
    description: "Бери нашу семёрку без залога. Довези заказ, и денег на ремонт хватит. Машина застрахована.",
    mission: { ...mission, missionId: "RENTAL", rules: { ...mission.rules, base: RENTAL_PAY, showZones: [] } },
  };
}

export function getOfferCard(offer: FreeOffer): SeasonCard | undefined {
  const card = (offer.launch === "free" ? ALL_FREE : ALL_REMATCH).get(offer.templateId);
  const path = offer.launch === "free" ? FREE_TEMPLATES.find(template => template.id === offer.templateId)?.pathVariant : undefined;
  return card && card.route.mapId === offer.cityId
    ? { ...card, routeVariant: path, launch: offer.launch, rewardKey: offer.rewardKey, offerId: offer.offerId }
    : undefined;
}

export function getBoardSlots(career: SeasonProfile["career"], cityId: CityId) {
  if (!hasArrived(career, cityId) || !career.completedMissionIds.includes("K01")) return [];
  const free = FREE_TEMPLATES.filter(row => row.cityId === cityId && ALL_FREE.has(row.id)
    && (career.creditsCompleted || row.pathVariant === "A" && ["O", "F"].includes(row.cargoFamily)));
  const club = career.creditsCompleted ? REMATCHES.filter(row => row.cityId === cityId && ALL_REMATCH.has(row.id)) : [];
  return [...free.map(row => ({ templateId: row.id, launch: "free" as const })),
    ...club.map(row => ({ templateId: row.id, launch: "rematch" as const }))];
}

export function compileRunPlan(card: SeasonCard, vehicle: RunPlan["vehicle"], assistance?: AttemptAssistance): RunPlan {
  return {
    ...card.mission, vehicle: card.launch === "rental" ? { carId: STARTER_CAR_ID, tune: {} } : vehicle, launch: card.launch, rewardKey: card.rewardKey, offerId: card.offerId,
    routeVariant: card.routeVariant ?? "main", timeOfDay: card.timeOfDay ?? "evening",
    mapId: card.route.mapId, trafficSeed: card.route.trafficSeed, assistance,
    rivalPace: assistance === "calmer-pace" ? card.route.competition?.calmerPace : undefined,
  };
}
