/**
 * Run Replay display-only redaction for stored event text and payloads.
 *
 * Run logs remain unchanged. This helper only protects Run Replay's renderer
 * summaries, errors and expanded payloads from displaying credentials.
 */
export const REDACTED_RUN_REPLAY_VALUE = '<redacted>';

const SECRET_KEY_RE = /token|secret|password|passwd|pwd|api[-_]?key|access[-_]?key|auth|credential|bearer|session|private|passphrase|cookie|signature|^sig$|^key$/i;
const TOKEN_COUNT_KEYS = new Set(['inputTokens', 'outputTokens']);
const ARRAY_LIMIT = 50;
const DEPTH_LIMIT = 4;

const SECRET_VALUE_RE = /Bearer\s+[^\s"'<>]+|sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/i;

const SECRET_ASSIGNMENT_RE = /(?:^|[\s,{;?&"'])["']?(?:[A-Za-z_][A-Za-z0-9._-]*[_-])?(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|x[-_]amz[-_](?:security[-_]token|credential|signature)|session[-_]?token|signature|sig|client[_-]?(?:id[_-]?)?secret|access[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie|secret[_-]?key|client[_-]?secret|session[_-]?(?:id|token)|key)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s"',}\]]+)/i;

const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const JWT_VALUE_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;

const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/i;

function containsCredential(value: string): boolean {
  return SECRET_VALUE_RE.test(value)
    || JWT_VALUE_RE.test(value)
    || SECRET_ASSIGNMENT_RE.test(value)
    || URL_USERINFO_RE.test(value)
    || PRIVATE_KEY_BLOCK_RE.test(value);
}

/** Return a safe, non-mutating copy for UI display; never use for tool execution. */
export function redactRunReplayValue(value: unknown, key = '', depth = 0): unknown {
  if (key && !TOKEN_COUNT_KEYS.has(key) && SECRET_KEY_RE.test(key)) return REDACTED_RUN_REPLAY_VALUE;

  if (typeof value === 'string') {
    return containsCredential(value) ? REDACTED_RUN_REPLAY_VALUE : value;
  }
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') {
    return value;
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
