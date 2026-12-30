import { redactDisplayValue } from './displayValueRedaction';

const REDACTED_FALLBACK = '<redacted>';

/** Normalize supported exception shapes before display-only redaction. */
export function safeMcpAppsErrorMessage(error: unknown): string {
  let message = '';
  try {
    if (error instanceof Error) {
      message = error.message;
    } else if (typeof error === 'string') {
      message = error;
    } else if (error !== null && typeof error === 'object' && 'message' in error) {
      const candidate = (error as { message?: unknown }).message;
      if (typeof candidate === 'string') message = candidate;
    }
  } catch {
    return REDACTED_FALLBACK;
  }

  const safeMessage = redactDisplayValue(message);
  return typeof safeMessage === 'string' && safeMessage.trim() !== ''
    ? safeMessage
    : REDACTED_FALLBACK;
}
