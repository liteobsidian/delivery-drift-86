import type { HeroModelKey } from "../types";

export const CATALOG_VERSION = 1;
export const STARTER_CAR_ID = "vaz2107turbo" as const;
export const PART_PRICES = [4000, 10000, 22000] as const;

const cars = [
  [STARTER_CAR_ID, 0],
  ["ae86", 30000],
  ["silvia", 52000],
  ["350z", 75000],
  ["subaru", 95000],
  ["rx7", 115000],
  ["r32", 135000],
  ["evo", 155000],
  ["supra", 180000],
  ["r34", 205000],
  ["supra-a90", 230000],
  ["m4-g82", 260000],
  ["nsx", 300000],
] as const satisfies readonly (readonly [HeroModelKey, number])[];

export const CAR_CATALOG = cars.map(([id, priceRub], index) => ({
  id,
  priceRub,
  requiredCarId: cars[index - 1]?.[0] ?? null,
  repairRateRub: 25,
}));

export function catalogCar(id: string) {
  return CAR_CATALOG.find(car => car.id === id);
}
