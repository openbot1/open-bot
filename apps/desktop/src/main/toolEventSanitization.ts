/**
 * Sanitize live tool events before IPC to the renderer.
 *
 * The durable harness/run-log sanitizers intentionally use a 2 KB string
 * limit. A live tool card may need a larger result preview, so this mirrors
 * the same redaction rules while retaining up to the existing 20 KB tool
 * result cap. Values remain local to the app; this is display-boundary
 * redaction, not data erasure from execution memory or durable logs.
 */
import {
  REDACTED,
  redactSecrets,
  sanitizeRunLogString,
} from '@open-bot/core';

const MAX_TOOL_EVENT_DISPLAY_STRING_CHARS = 20_000;
// Keep the durable sanitizer's structural bounds without using its 2 KB text cap.
const MAX_TOOL_EVENT_ARRAY_ITEMS = 50;
const MAX_TOOL_EVENT_DEPTH = 4;
const SECRET_KEY_RE = /token|secret|password|passwd|api[-_]?key|auth|credential|bearer|session|private/i;
const TOKEN_COUNT_KEYS = new Set([
  'inputTokens',
  'outputTokens',
  'tokensUsed',
  'totalTokens',
  'tokensBefore',
  'tokensAfter',
]);

function sanitizeValue(value: unknown, knownSecrets: readonly string[], depth: number): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return redactSecrets(
      sanitizeRunLogString(value, MAX_TOOL_EVENT_DISPLAY_STRING_CHARS),
      [...knownSecrets],
    );
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_TOOL_EVENT_DEPTH) return '[nested content omitted]';
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_TOOL_EVENT_ARRAY_ITEMS)
      .map((entry) => sanitizeValue(entry, knownSecrets, depth + 1));
  }
  if (typeof value === 'object') {
    const safe: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!TOKEN_COUNT_KEYS.has(key) && SECRET_KEY_RE.test(key)) {
        safe[key] = REDACTED;
      } else {
        safe[key] = sanitizeValue(entry, knownSecrets, depth + 1);
      }
    }
    return safe;
  }
  return String(value);
}

/**
 * Return a bounded, non-mutating copy of a tool event payload safe for the
 * local renderer. Secret-shaped property names, common token patterns and
 * known provider keys are redacted before the IPC boundary.
 */
export function sanitizeToolEventPayload<T>(payload: T, knownSecrets: readonly string[] = []): T {
  return sanitizeValue(payload, knownSecrets, 0) as T;
}
