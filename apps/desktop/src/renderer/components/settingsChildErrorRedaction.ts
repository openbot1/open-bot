/**
 * Settings-child display errors share the desktop's canonical credential
 * redactor. Keep this compatibility module so existing settings surfaces
 * retain their import path while using the same matching policy.
 */
import {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
} from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Convert an exception into safe UI feedback without changing the original value. */
export function redactErrorMessage(value: unknown, fallback: string): string {
  const message = value instanceof Error ? value.message : typeof value === 'string' ? value : fallback;
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' ? safeMessage : fallback;
}
