export const GARAGE_PAINTS = [
  { id: 1, name: "Янтарь порта", color: 0xf3a648, fragments: 1 },
  { id: 2, name: "Неон причала", color: 0x45d3c7, fragments: 3 },
  { id: 3, name: "Полночный перламутр", color: 0xb48cff, fragments: 5 },
] as const;

const RACES_PER_REWARD = 3;
const MAX_FRAGMENTS = GARAGE_PAINTS[2].fragments;
const SWAPS = [[0, 7], [2, 4], [3, 8]] as const;

export interface RewardProgress {
  races: number;
  available: boolean;
  fragments: number;
  paint: number;
}

export function readRewardProgress(value: unknown): RewardProgress {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const bounded = (input: unknown, max: number) => typeof input === "number" && Number.isFinite(input)
    ? Math.max(0, Math.min(max, Math.floor(input))) : 0;
  const fragments = bounded(saved.fragments, MAX_FRAGMENTS);
  const paint = GARAGE_PAINTS.find((item) => item.id === saved.paint && item.fragments <= fragments)?.id ?? 0;
  return { races: bounded(saved.races, RACES_PER_REWARD - 1), available: saved.available === true && fragments < MAX_FRAGMENTS, fragments, paint };
}

export function recordRewardRace(progress: RewardProgress): boolean {
  if (progress.fragments >= MAX_FRAGMENTS) return false;
  progress.races = (progress.races + 1) % RACES_PER_REWARD;
  if (progress.races !== 0) return false;
  progress.available = true;
  return true;
}

export function nextGaragePaint(progress: RewardProgress) {
  const paint = GARAGE_PAINTS.find((item) => item.fragments > progress.fragments);
  if (!paint) return undefined;
  const previous = GARAGE_PAINTS.find((item) => item.id === paint.id - 1)?.fragments ?? 0;
  return { paint, earned: progress.fragments - previous, needed: paint.fragments - previous };
}

/** Called once by the current reward source after it confirms completion. */
export function grantGarageReward(progress: RewardProgress) {
  const next = nextGaragePaint(progress);
  if (!progress.available || !next) return undefined;
  progress.available = false;
  progress.fragments++;
  return { ...next, unlocked: next.earned + 1 === next.needed, earned: next.earned + 1 };
}

export function createPuzzle(round: number): number[] {
  const tiles = Array.from({ length: 9 }, (_, i) => i);
  for (const [a, b] of SWAPS) swapTiles(tiles, (a + round) % 9, (b + round) % 9);
  return tiles;
}

export function swapTiles(tiles: number[], first: number, second: number): void {
  [tiles[first], tiles[second]] = [tiles[second], tiles[first]];
}

export function isPuzzleSolved(tiles: readonly number[]): boolean {
  return tiles.length === 9 && tiles.every((tile, index) => tile === index);
}
