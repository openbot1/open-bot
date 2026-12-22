import type { DetectedEnginesView } from '../types';

/**
 * Merge only the engine affected by an IPC toggle. The IPC response is a
 * whole-engine snapshot, so replacing the whole renderer state can erase a
 * different engine's newer optimistic update or completed response.
 */
export function mergeEngineToggleResult(
  current: DetectedEnginesView | null,
  result: DetectedEnginesView,
  kind: string,
): DetectedEnginesView {
  if (!current) return result;
  const updatedEngine = result.engines[kind];
  // A newer full snapshot may remove this engine while the toggle is pending.
  // Ignore the stale IPC result rather than resurrecting a removed engine.
  if (!updatedEngine || !current.engines[kind]) return current;

  return {
    ...current,
    // The toggle operation only owns the enabled bit. A newer redetect may
    // already have supplied fresher identity/version/diagnostic metadata.
    detectedAt: current.detectedAt,
    engines: {
      ...current.engines,
      [kind]: {
        ...current.engines[kind],
        enabled: updatedEngine.enabled,
      },
    },
  };
}

/**
 * Apply a fresh full-engine snapshot without allowing it to overwrite the
 * optimistic enabled value of any engine whose toggle IPC is still pending.
 * Metadata from the fresh snapshot is retained. Engines removed by the
 * snapshot stay removed rather than being resurrected from the old state.
 */
export function mergeEngineSnapshotPreservingPending(
  current: DetectedEnginesView | null,
  result: DetectedEnginesView,
  pendingKinds: ReadonlySet<string>,
): DetectedEnginesView {
  if (!current) return result;

  // Main sends the same full snapshot through both the IPC response and
  // engines:changed event. Delivery order is not guaranteed, so compare
  // each row's observation time instead of blindly replacing the inventory.
  const compareTimestamp = (next: string, previous: string): number => {
    const nextMs = Date.parse(next);
    const previousMs = Date.parse(previous);
    if (Number.isFinite(nextMs) && Number.isFinite(previousMs)) {
      return Math.sign(nextMs - previousMs);
    }
    // ISO timestamps are the production contract; lexical ordering is a
    // deterministic compatibility fallback for older test/fixture snapshots.
    const nextText = typeof next === 'string' ? next : '';
    const previousText = typeof previous === 'string' ? previous : '';
    return nextText.localeCompare(previousText);
  };

  const snapshotOrder = compareTimestamp(result.detectedAt, current.detectedAt);
  const engines = { ...current.engines };

  // Only a newer inventory-wide snapshot can confirm that a detector was
  // removed. Older event deliveries must not remove newly current rows.
  if (snapshotOrder > 0) {
    for (const kind of Object.keys(engines)) {
      if (!(kind in result.engines)) delete engines[kind];
    }
  }

  for (const [kind, nextEngine] of Object.entries(result.engines)) {
    const currentEngine = current.engines[kind];
    if (!currentEngine) {
      if (snapshotOrder > 0) engines[kind] = nextEngine;
      continue;
    }

    // A newer row wins; equal or older row timestamps preserve current data.
    if (compareTimestamp(nextEngine.detectedAt, currentEngine.detectedAt) <= 0) continue;
    engines[kind] = pendingKinds.has(kind)
      ? { ...nextEngine, enabled: currentEngine.enabled }
      : nextEngine;
  }

  return {
    detectedAt: snapshotOrder > 0 ? result.detectedAt : current.detectedAt,
    engines,
  };
}


/**
 * Merge a per-engine redetect response without replacing unrelated rows.
 * The IPC payload is a full inventory snapshot, but this operation only owns
 * the requested engine. Per-engine observation timestamps reject stale
 * completions, and a removed row is never resurrected by an older response.
 */
export function mergeEngineRedetectResult(
  current: DetectedEnginesView | null,
  result: DetectedEnginesView,
  kind: string,
  pendingKinds: ReadonlySet<string> = new Set(),
): DetectedEnginesView | null {
  if (!current) return result;
  const currentEngine = current.engines[kind];
  // A newer inventory refresh may have removed the row while this request ran.
  if (!currentEngine) return current;

  const compareTimestamp = (next: string, previous: string): number => {
    const nextMs = Date.parse(next);
    const previousMs = Date.parse(previous);
    if (Number.isFinite(nextMs) && Number.isFinite(previousMs)) {
      return Math.sign(nextMs - previousMs);
    }
    // Detector timestamps are ISO strings. Keep a deterministic fallback for
    // older persisted/test snapshots rather than silently treating them as newer.
    return next.localeCompare(previous);
  };
  const snapshotOrder = compareTimestamp(result.detectedAt, current.detectedAt);
  const nextEngine = result.engines[kind];

  // A per-engine response owns one row. Missing target data is malformed/stale,
  // not proof that the full inventory removed this engine.
  if (!nextEngine) return current;

  // A newer detection for this engine wins, irrespective of other rows or the
  // order in which independent per-engine IPC requests complete.
  if (compareTimestamp(nextEngine.detectedAt, currentEngine.detectedAt) <= 0) {
    return current;
  }

  return {
    ...current,
    detectedAt: snapshotOrder > 0 ? result.detectedAt : current.detectedAt,
    engines: {
      ...current.engines,
      [kind]: pendingKinds.has(kind)
        ? { ...nextEngine, enabled: currentEngine.enabled }
        : nextEngine,
    },
  };
}

/** Roll back only the failed engine, preserving all other current engine state. */
export function rollbackEngineToggle(
  current: DetectedEnginesView | null,
  kind: string,
  previousEnabled: boolean | undefined,
): DetectedEnginesView | null {
  if (!current || previousEnabled === undefined) return current;
  const currentEngine = current.engines[kind];
  if (!currentEngine) return current;

  return {
    ...current,
    engines: {
      ...current.engines,
      [kind]: {
        ...currentEngine,
        enabled: previousEnabled,
      },
    },
  };
}

/** Prevent overlapping requests for one engine while allowing other engines to proceed. */
export function reserveEngineToggle(pending: Set<string>, kind: string): boolean {
  if (pending.has(kind)) return false;
  pending.add(kind);
  return true;
}

export function releaseEngineToggle(pending: Set<string>, kind: string): void {
  pending.delete(kind);
}
