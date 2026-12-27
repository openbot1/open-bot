import { redactErrorMessage } from './settingsChildErrorRedaction';

/** Keep useful ordinary IPC diagnostics while hiding credential-shaped values. */
export function safePluginMarketplaceErrorMessage(error: unknown, fallback: string): string {
  let candidate: unknown = error;
  try {
    if (error !== null && typeof error === 'object' && !(error instanceof Error) && 'message' in error) {
      candidate = (error as { message?: unknown }).message;
    }
  } catch {
    return fallback;
  }
  const safe = redactErrorMessage(candidate, fallback);
  return safe.trim() ? safe : fallback;
}
