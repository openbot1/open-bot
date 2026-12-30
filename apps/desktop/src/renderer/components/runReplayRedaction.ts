/**
 * Run Replay display-only redaction for stored event text and payloads.
 *
 * Run logs remain unchanged. This helper only protects Run Replay's renderer
 * summaries, errors and expanded payloads from displaying credentials.
 */
import { REDACTED_DISPLAY_VALUE, redactDisplayValue } from './displayValueRedaction';

export const REDACTED_RUN_REPLAY_VALUE = REDACTED_DISPLAY_VALUE;

const ARRAY_LIMIT = 50;
const DEPTH_LIMIT = 4;

// Keep Run Replay's fail-closed handling for truncated PEM material while
// sharing the same boundary-aware key, token, assignment, URL and webhook
// matchers used by the rest of the desktop renderer.
const PRIVATE_KEY_MARKER_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|-----END [A-Z0-9 ]*PRIVATE KEY-----/i;

// Retain exact `key` field/assignment coverage without matching publicKey or ordinary prose.
const BARE_KEY_ASSIGNMENT_RE = /(?:^|[\s,{;&?#"'])["']?key["']?\s*=\s*(?:"[^"]+"|'[^']+'|[^\s"',}&\]#]+)/i;

/** Return a safe, non-mutating value for display. Never use for execution or persistence. */
export function redactRunReplayValue(value: unknown, key = '', depth = 0): unknown {
  if (key && (key.toLowerCase() === 'key' || redactDisplayValue('', key, depth) === REDACTED_DISPLAY_VALUE)) {
    return REDACTED_RUN_REPLAY_VALUE;
  }

  if (typeof value === 'string') {
    return PRIVATE_KEY_MARKER_RE.test(value) || BARE_KEY_ASSIGNMENT_RE.test(value)
      ? REDACTED_RUN_REPLAY_VALUE
      : redactDisplayValue(value, key, depth);
  }
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') {
    return redactDisplayValue(value, key, depth);
  }
  if (depth >= DEPTH_LIMIT) return '[nested content omitted]';

  if (Array.isArray(value)) {
    return value.slice(0, ARRAY_LIMIT).map((entry) => redactRunReplayValue(entry, key, depth + 1));
  }

  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => [
        entryKey,
        redactRunReplayValue(entryValue, entryKey, depth + 1),
      ]),
    );
  }

  return String(value);
}

// Fields that are useful to internal orchestration but should not be repeated
// in the cross-run event payload shown to a human. The event card already
// presents its own short run reference separately.
const HIDDEN_RUN_IDENTIFIER_KEYS = new Set([
  'runid',
  'botid',
  'parentrunid',
  'childrunid',
  'otherrunid',
  'sessionid',
]);

function normalizeRunIdentifierKey(key: string): string {
  return key.replace(/[-_]/g, '').toLowerCase();
}

/** Apply Run Replay credential redaction and hide internal run identifiers for UI payload previews. */
export function redactRunReplayPayload(value: unknown): unknown {
  const redacted = redactRunReplayValue(value);
  const hideIdentifiers = (entry: unknown): unknown => {
    if (Array.isArray(entry)) return entry.map(hideIdentifiers);
    if (typeof entry !== 'object' || entry === null) return entry;
    return Object.fromEntries(
      Object.entries(entry as Record<string, unknown>)
        .filter(([key]) => !HIDDEN_RUN_IDENTIFIER_KEYS.has(normalizeRunIdentifierKey(key)))
        .map(([key, nested]) => [key, hideIdentifiers(nested)]),
    );
  };
  return hideIdentifiers(redacted);
}
