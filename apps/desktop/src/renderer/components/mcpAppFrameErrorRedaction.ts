import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

/** Sanitize MCP App frame error strings at the sandbox-to-host display boundary. */
export function safeMcpAppFrameError(value: unknown, fallback: string): string {
  const candidate = value instanceof Error ? value.message : value;
  const safe = redactDisplayValue(candidate);
  return typeof safe === 'string' && safe.trim() !== '' ? safe : fallback;
}

export { REDACTED_DISPLAY_VALUE };
