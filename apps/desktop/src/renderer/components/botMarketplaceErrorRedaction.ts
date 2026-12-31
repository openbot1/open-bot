import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Sanitize bot marketplace catalog/install/rating failures at the UI boundary. */
export function redactBotMarketplaceErrorMessage(error: unknown, fallback: string): string {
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
