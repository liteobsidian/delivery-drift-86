import { pointInPolygon } from "./city-building-layout";
import type { CityParcel, WaterArea } from "./map-layouts";

type Deck = Pick<CityParcel, "x" | "z" | "width" | "depth" | "rotation">;

export function isOpenWater(areas: readonly WaterArea[], decks: readonly Deck[], x: number, z: number): boolean {
  if (!areas.some(({ points }) => pointInPolygon(x, z, points))) return false;
  return !decks.some((deck) => {
    const dx = x - deck.x;
    const dz = z - deck.z;
    const c = Math.cos(deck.rotation);
    const s = Math.sin(deck.rotation);
    return Math.abs(dx * c + dz * s) <= deck.width / 2 &&
      Math.abs(dz * c - dx * s) <= deck.depth / 2;
  });
}
