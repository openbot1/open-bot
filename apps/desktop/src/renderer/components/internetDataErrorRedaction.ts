import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Sanitize transient Internet Data operation failures at the renderer boundary. */
export function redactInternetErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' && safeMessage.trim() !== ''
    ? safeMessage
    : fallback;
}

/** Sanitize a persisted watch diagnostic without mutating the watch record. */
export function redactInternetStatusMessage(message: string): string {
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' ? safeMessage : REDACTED_DISPLAY_VALUE;
}
