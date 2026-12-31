import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export { REDACTED_DISPLAY_VALUE, redactDisplayValue };

/**
 * Sanitize an agent workflow failure before it enters renderer-visible state.
 * Display-only: do not use this value to modify IPC payloads or persistence.
 */
export function redactAgentWorkflowError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' && safeMessage.trim() !== ''
    ? safeMessage
    : fallback;
}
