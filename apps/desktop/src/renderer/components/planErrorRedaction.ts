import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

/** Redact exception text before it enters a Planner error alert. */
export function redactPlanErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return redactPlanErrorText(message, fallback);
}

/** Redact persisted/coordinator error text only at the renderer display boundary. */
export function redactPlanErrorText(value: string | null | undefined, fallback: string): string {
  const candidate = typeof value === 'string' ? value : '';
  const safe = redactDisplayValue(candidate);
  return typeof safe === 'string' && safe.trim() !== '' ? safe : fallback;
}

/** Expose the canonical marker for focused regression tests. */
export { REDACTED_DISPLAY_VALUE };
