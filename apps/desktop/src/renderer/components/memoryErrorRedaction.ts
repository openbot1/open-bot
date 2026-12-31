import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';
export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/**
 * Convert an exception in the Memory workspace into safe, localized UI feedback.
 * This boundary is display-only: never use the result for IPC, persistence,
 * export payloads, or memory execution decisions.
 */
export function redactMemoryErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' && safeMessage.trim() !== ''
    ? safeMessage
    : fallback;
}
