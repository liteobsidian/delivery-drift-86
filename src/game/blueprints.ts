import { utcWeekKey, weeklyRouteIds, type WeeklyRoute } from "./retention";
import { MAP_IDS } from "./types";

export const BLUEPRINT_PARTS = [
  { id: "mesh", name: "Бронзовая сетка" },
  { id: "forged", name: "Раллийный диск" },
] as const;
export const BLUEPRINT_ROUTES_REQUIRED = 2;

export type BlueprintPartId = (typeof BLUEPRINT_PARTS)[number]["id"];

export interface BlueprintProgress {
  selected: BlueprintPartId | null;
  routes: Record<BlueprintPartId, string[]>;
  videos: Partial<Record<BlueprintPartId, string>>;
}

interface BlueprintCredit {
  id: BlueprintPartId;
  count: number;
  unlocked: boolean;
}

export function isBlueprintPartId(value: unknown): value is BlueprintPartId {
  return BLUEPRINT_PARTS.some(({ id }) => id === value);
}

function isWeeklyRouteId(id: unknown, week: string): id is string {
  if (typeof id !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return false;
  const monday = new Date(`${week}T00:00:00Z`);
  if (!Number.isFinite(monday.getTime()) || utcWeekKey(monday) !== week) return false;
  return MAP_IDS.some((mapId) => weeklyRouteIds(week, mapId).includes(id));
}

export function readBlueprintProgress(value: unknown): BlueprintProgress {
  const saved = value as Partial<BlueprintProgress> | null | undefined;
  const progress: BlueprintProgress = {
    selected: isBlueprintPartId(saved?.selected) ? saved.selected : null,
    routes: { mesh: [], forged: [] },
    videos: {},
  };
  const credited = new Set<string>();
  for (const { id } of BLUEPRINT_PARTS) {
    const savedRoutes = saved?.routes?.[id];
    if (!Array.isArray(savedRoutes)) continue;
    const routes = progress.routes[id];
    for (const candidate of savedRoutes) {
      if (typeof candidate !== "string" || credited.has(candidate) ||
        !isWeeklyRouteId(candidate, candidate.slice(0, 10))) continue;
      credited.add(candidate);
      routes.push(candidate);
      if (routes.length === BLUEPRINT_ROUTES_REQUIRED) break;
    }
    const video = saved?.videos?.[id];
    if (typeof video === "string" && videoRewardDay(progress, id, new Date(`${video}T00:00:00Z`)) === video) {
      progress.videos[id] = video;
    }
  }
  return progress;
}

export function blueprintFragments(progress: BlueprintProgress, id: BlueprintPartId): number {
  return progress.routes[id].length + Number(progress.videos[id] !== undefined);
}

export function isBlueprintUnlocked(progress: BlueprintProgress, id: BlueprintPartId): boolean {
  return blueprintFragments(progress, id) >= BLUEPRINT_ROUTES_REQUIRED;
}

export function selectBlueprintPart(progress: BlueprintProgress, id: BlueprintPartId | null): boolean {
  if (progress.selected === id || (id && isBlueprintUnlocked(progress, id))) return false;
  progress.selected = id;
  return true;
}

/** Call after a successful weekly delivery. An exact route can credit only one part. */
export function creditBlueprintRoute(
  progress: BlueprintProgress, route: Pick<WeeklyRoute, "id" | "week">,
): BlueprintCredit | null {
  const id = progress.selected;
  if (!id || isBlueprintUnlocked(progress, id) || !isWeeklyRouteId(route.id, route.week) ||
    BLUEPRINT_PARTS.some((part) => progress.routes[part.id].includes(route.id))) return null;

  const count = progress.routes[id].push(route.id);
  return { id, count, unlocked: isBlueprintUnlocked(progress, id) };
}

function videoRewardDay(progress: BlueprintProgress, id: BlueprintPartId, date: Date): string | null {
  if (progress.routes[id].length !== 1 || progress.videos[id] || !Number.isFinite(date.getTime())) return null;
  const day = date.toISOString().split("T", 1)[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || BLUEPRINT_PARTS.some((part) => progress.videos[part.id] === day)) return null;
  return day;
}

export function canEarnBlueprintVideo(progress: BlueprintProgress, id: BlueprintPartId, date: Date): boolean {
  return progress.selected === id && videoRewardDay(progress, id, date) !== null;
}

/** Pass the blueprint approved by canEarnBlueprintVideo at launch after the provider confirms the reward. */
export function creditBlueprintVideo(progress: BlueprintProgress, id: BlueprintPartId, date: Date): BlueprintCredit | null {
  const day = videoRewardDay(progress, id, date);
  if (!day) return null;
  progress.videos[id] = day;
  return { id, count: blueprintFragments(progress, id), unlocked: isBlueprintUnlocked(progress, id) };
}
