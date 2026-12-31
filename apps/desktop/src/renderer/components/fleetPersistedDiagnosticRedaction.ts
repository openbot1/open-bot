import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/** Redact persisted fleet diagnostics at render time without changing source records. */
export function redactFleetPersistedDiagnostic(value: string): string {
  const safeValue = redactDisplayValue(value);
  return typeof safeValue === 'string' ? safeValue : REDACTED_DISPLAY_VALUE;
}
