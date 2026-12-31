import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Redact provider probe diagnostics at the renderer boundary only. */
export function redactRouterHealthError(value: string): string {
  const safeValue = redactDisplayValue(value);
  return typeof safeValue === 'string' ? safeValue : REDACTED_DISPLAY_VALUE;
}
