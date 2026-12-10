const wholeNumber = new Intl.NumberFormat("ru-RU", { useGrouping: false, maximumFractionDigits: 0 });
const compactDecimal = new Intl.NumberFormat("ru-RU", { useGrouping: false, maximumFractionDigits: 1 });

const units = [
  { divisor: 1_000_000_000_000, suffix: "трлн" },
  { divisor: 1_000_000_000, suffix: "млрд" },
  { divisor: 1_000_000, suffix: "М" },
  { divisor: 1_000, suffix: "к" },
] as const;

export function formatCompactNumber(value: number): string {
  const magnitude = Math.abs(value);
  let index = units.findIndex(({ divisor }) => magnitude >= divisor);
  if (!Number.isFinite(value) || index < 0) return wholeNumber.format(value);

  // Promote rounded 1000к to 1М (and likewise for the higher units).
  if (index > 0 && Math.round(magnitude / (units[index].divisor / 10)) >= 10_000) index--;
  const { divisor, suffix } = units[index];
  return `${compactDecimal.format(value / divisor)}${suffix}`;
}

export function cargoPercent(cargo: number): number {
  return Math.floor(Math.max(0, Math.min(100, cargo)));
}
