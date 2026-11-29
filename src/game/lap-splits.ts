export function sanitizeLapSplits(value: unknown, total: number, gateCount: number): number[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length !== gateCount) return undefined;

  const splits: number[] = [];
  let previous = 0;
  for (const elapsed of value) {
    if (typeof elapsed !== "number" || !Number.isFinite(elapsed) || elapsed <= previous) return undefined;
    splits.push(elapsed);
    previous = elapsed;
  }
  return previous === total ? splits : undefined;
}

export function lapSplitDelta(elapsed: number, reference: readonly number[] | undefined, gateIndex: number): number | undefined {
  const baseline = reference?.[gateIndex];
  return baseline === undefined ? undefined : elapsed - baseline;
}

export function formatLapSplitDelta(delta: number): string {
  const tenths = Math.round(Math.abs(delta) * 10);
  const sign = tenths === 0 ? "±" : delta < 0 ? "−" : "+";
  return `${sign}${(tenths / 10).toFixed(1).replace(".", ",")} с`;
}
