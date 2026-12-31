import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Sanitize computer probe/action failures only as they enter visible renderer state. */
export function redactComputerErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : fallback;
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' && safeMessage.trim() !== ''
    ? safeMessage
    : fallback;
}
