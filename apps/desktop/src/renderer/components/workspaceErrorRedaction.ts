import { redactDisplayValue } from './displayValueRedaction';

/** Normalize operational workspace exceptions at the display boundary only. */
export function redactWorkspaceErrorMessage(value: unknown, fallback: string): string {
  const message = value instanceof Error
    ? value.message
    : typeof value === 'string'
      ? value
      : fallback;
  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' && safeMessage.trim() !== ''
    ? safeMessage
    : fallback;
}
