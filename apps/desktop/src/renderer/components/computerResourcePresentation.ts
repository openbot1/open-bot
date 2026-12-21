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

export function usedPercentFromFreeRatio(freeRatio: number, totalBytes: number): number | null {
  // The probe uses freeRatio=0 when it cannot determine a positive total.
  // Do not turn that sentinel into a false 100%-used reading.
  if (!Number.isFinite(freeRatio) || !Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  const boundedFree = Math.max(0, Math.min(1, freeRatio));
  return ratioToPercent(1 - boundedFree);
}
