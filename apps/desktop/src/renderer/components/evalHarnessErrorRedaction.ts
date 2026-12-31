import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Sanitize recorded-run evaluation failures at the renderer display boundary. */
export function redactEvalHarnessErrorMessage(error: unknown, fallback: string): string {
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
