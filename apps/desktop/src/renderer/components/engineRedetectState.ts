/**
 * Track per-engine redetect requests independently. Different engines may
 * be scanned concurrently; duplicate requests for the same engine are
 * single-flight so an earlier completion cannot clear a later spinner.
 */
export function reserveEngineRedetect(pending: Set<string>, kind: string): boolean {
  if (pending.has(kind)) return false;
  pending.add(kind);
  return true;
}

export function releaseEngineRedetect(pending: Set<string>, kind: string): void {
  pending.delete(kind);
}
