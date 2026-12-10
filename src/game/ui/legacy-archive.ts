import { ACHIEVEMENTS } from "../achievements";
import { BLUEPRINT_PARTS, isBlueprintUnlocked } from "../blueprints";
import { EVENTS } from "../career";
import { WORLD_MAPS } from "../config";
import type { SeasonProfile } from "../profile/model";
import { GARAGE_PAINTS } from "../reward-puzzle";
import { weeklyRoutes } from "../retention";

export interface LegacyArchiveEntry { category: string; title: string; detail: string }

export function legacyArchive(legacy: SeasonProfile["legacy"]): LegacyArchiveEntry[] {
  if (!legacy) return [];
  const city = (map: string) => WORLD_MAPS.find(item => item.id === map)?.name ?? map;
  const events = EVENTS.flatMap(event => {
    const stars = legacy.career?.[event.id] ?? 0;
    return stars > 0 ? [{ category: "Старый этап", title: event.title, detail: `${city(event.map)} · ${stars} из 3 звёзд` }] : [];
  });
  const weeks = Object.entries(legacy.weeklyCompletions ?? {}).flatMap(([week, ids]) =>
    WORLD_MAPS.flatMap(map => weeklyRoutes(new Date(`${week}T00:00:00Z`), map.id)
      .filter(route => ids.includes(route.id))
      .map(route => ({ category: "Еженедельное событие", title: route.title, detail: `${map.name} · ${week}` }))));
  const achievements = ACHIEVEMENTS.filter(entry => legacy.unlockedAch?.includes(entry.id)).map(entry => ({
    category: "Старое достижение", title: entry.name, detail: entry.desc,
  }));
  const items: LegacyArchiveEntry[] = GARAGE_PAINTS.filter(paint => paint.fragments <= (legacy.rewardPuzzle?.fragments ?? 0)).map(paint => ({
    category: "Окраска AE86", title: paint.name, detail: "Перенесена из прежнего гаража",
  }));
  items.push(...BLUEPRINT_PARTS.filter(part => !!legacy.blueprints && isBlueprintUnlocked(legacy.blueprints, part.id)).map(part => ({
    category: "Диски AE86", title: part.name, detail: "Перенесены из прежнего гаража",
  })));
  if (legacy.neva?.bridgeRim) items.push({ category: "Диски AE86", title: "Невский диск", detail: "Награда за Невский контракт" });
  return [...items, ...events, ...weeks, ...achievements];
}
