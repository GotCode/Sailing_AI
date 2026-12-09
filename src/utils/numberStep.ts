/** Keep `v` within min..max, on the step grid; anything not a number gives `fallback` */
export function clampStep(v: number, min: number, max: number, step = 1, fallback = min): number {
  if (!Number.isFinite(v)) return fallback;
  const snapped = Math.round(v / step) * step;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
}
