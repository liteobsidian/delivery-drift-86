// Mean of current price / pre-market price for the twelve purchasable cars.
// The AE86 started free, so its catalogue value is omitted from the average.
const LEGACY_MONEY_SCALE = 152.1477741555765;

export const ECONOMY_VERSION = 1;

export function scaleMoney(legacyAmount: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.round(legacyAmount * LEGACY_MONEY_SCALE));
}
