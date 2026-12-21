/**
 * Bounded percentage helpers for host resource meters.
 *
 * OS probes can report rounded, missing or briefly out-of-range ratios.
 * Keep the renderer presentation finite and within the progressbar contract.
 */
export function ratioToPercent(ratio: number): number | null {
  if (!Number.isFinite(ratio)) return null;
  return Math.round(Math.max(0, Math.min(1, ratio)) * 100);
}

export function usedPercentFromFreeRatio(freeRatio: number): number | null {
  if (!Number.isFinite(freeRatio)) return null;
  const boundedFree = Math.max(0, Math.min(1, freeRatio));
  return ratioToPercent(1 - boundedFree);
}
