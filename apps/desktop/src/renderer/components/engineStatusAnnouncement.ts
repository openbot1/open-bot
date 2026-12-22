/** A compact source snapshot used to announce only meaningful engine status changes. */
export interface EngineStatusAnnouncementEntry {
  kind: string;
  label: string;
  status: string;
}

/**
 * Return changed or newly discovered engines in the current inventory.
 * The caller can present this batch in one atomic live region instead of
 * emitting one polite announcement from each card during a full scan.
 */
export function changedEngineStatusEntries<T extends EngineStatusAnnouncementEntry>(
  previous: ReadonlyMap<string, string>,
  current: readonly T[],
): T[] {
  return current.filter((engine) => previous.get(engine.kind) !== engine.status);
}
