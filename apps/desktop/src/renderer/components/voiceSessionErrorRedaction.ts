import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';
export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Sanitize Voice Session failures only when they cross into visible UI state. */
export function redactVoiceSessionErrorMessage(error: unknown, fallback: string): string {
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
