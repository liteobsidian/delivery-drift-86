import { getStoryCard } from "../missions/content/registry";
import { TICKS_PER_SECOND } from "../missions/delivery";
import type { SeasonCard } from "../missions/season-entry";
import type { RaceResult } from "../missions/types";

export function careerStars(card: SeasonCard, result: RaceResult): number {
  const { family, metrics } = result;
  if (result.status !== (family === "delivery" ? "completed" : "won")) return 0;
  if (family === "delivery") {
    const cargo = metrics.cargoIntegrity ?? 0;
    return cargo >= 0.98 && result.violations.length === 0 ? 3 : cargo >= 0.95 ? 2 : 1;
  }
  let stars = 1;
  if (family === "sprint" && card.route.competition?.family === "sprint") {
    const target = card.route.competition.referenceTime * TICKS_PER_SECOND;
    const time = metrics.recordElapsedTicks ?? Infinity;
    stars = time <= target ? 3 : time <= target * 1.15 ? 2 : 1;
  }
  if (family === "tandem") {
    const score = metrics.score ?? 0;
    stars = score >= 160 ? 3 : score >= 130 ? 2 : 1;
  }
  return result.assistance === "calmer-pace" ? Math.min(stars, 2) : stars;
}

export function careerGoal(card: SeasonCard): string {
  const competition = card.route.competition;
  if (competition?.family === "sprint") return `Для 3 звёзд — победа за ≤ ${competition.referenceTime.toLocaleString("ru-RU")} с`;
  if (competition?.family === "tandem") return "Для 3 звёзд — победа со счётом от 160";
  return "Для 3 звёзд — груз от 98% без нарушений";
}

export function bestCareerStars(results: readonly RaceResult[]): ReadonlyMap<string, number> {
  const best = new Map<string, number>();
  for (const result of results) {
    const card = getStoryCard(result.missionId);
    if (!card || card.mission.family !== result.family) continue;
    const score = careerStars(card, result);
    if (score > (best.get(result.missionId) ?? 0)) best.set(result.missionId, score);
  }
  return best;
}
