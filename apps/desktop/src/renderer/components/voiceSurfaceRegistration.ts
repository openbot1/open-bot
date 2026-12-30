export interface VoiceSurfaceRegistrationResult {
  ok: boolean;
  surfaceId?: string;
}

export interface VoiceSurfaceLifecycleOptions {
  register: () => Promise<VoiceSurfaceRegistrationResult> | VoiceSurfaceRegistrationResult;
  unregister?: (surfaceId: string) => Promise<unknown> | unknown;
}

function retireSurface(
  surfaceId: string,
  unregister: VoiceSurfaceLifecycleOptions['unregister'],
): void {
  if (typeof unregister !== 'function') return;
  try {
    void Promise.resolve(unregister(surfaceId)).catch(() => undefined);
  } catch {
    // Cleanup is best-effort; a missing or shutting-down main process must
    // not leave an unhandled rejection in the renderer.
  }
}

/**
 * Owns one async voice-surface registration for one committed ChatView effect.
 * A late successful registration is immediately retired if cleanup has won
 * the race. Normal cleanup unregisters the ID exactly once.
 */
export function registerVoiceSurfaceLifecycle(
  options: VoiceSurfaceLifecycleOptions,
): () => void {
  let alive = true;
  let registeredSurfaceId: string | null = null;

  void Promise.resolve()
    .then(options.register)
    .then((result) => {
      const surfaceId = result?.surfaceId;
      if (!result?.ok || typeof surfaceId !== 'string' || surfaceId.length === 0) return;
      if (!alive) {
        retireSurface(surfaceId, options.unregister);
        return;
      }
      registeredSurfaceId = surfaceId;
    })
    .catch(() => undefined);

  return () => {
    if (!alive) return;
    alive = false;
    const surfaceId = registeredSurfaceId;
    registeredSurfaceId = null;
    if (surfaceId !== null) retireSurface(surfaceId, options.unregister);
  };
}
