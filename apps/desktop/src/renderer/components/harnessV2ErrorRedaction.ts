import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';
export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Keep credential-bearing Harness v2 failures out of visible renderer feedback. */
export function redactHarnessV2ErrorMessage(error: unknown, fallback: string): string {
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
