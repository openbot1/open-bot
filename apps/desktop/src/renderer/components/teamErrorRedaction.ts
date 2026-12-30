import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';
export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Normalize Team workspace failures at the display boundary only. */
export function safeTeamErrorMessage(error: unknown, fallback: string): string {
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
