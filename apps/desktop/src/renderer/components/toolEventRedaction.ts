/**
 * Display-only redaction for tool-call arguments and tool results.
 *
 * Tool-event data is still delivered and executed unchanged. This helper only
 * protects the renderer transcript from showing recognizable credentials.
 */
export const REDACTED_TOOL_EVENT_VALUE = '<redacted>';

const SECRET_KEY_RE = /token|secret|password|passwd|pwd|api[-_]?key|access[-_]?key|authorization|(?:^|[-_.])auth(?:$|[-_.])|auth(?:entication)?[-_]?(?:token|key|header|credential)|credential|bearer|session|private|passphrase|cookie|signature|^sig$/i;
const TOKEN_COUNT_KEYS = new Set(['inputTokens', 'outputTokens']);
const ARRAY_LIMIT = 50;
const DEPTH_LIMIT = 4;

const SECRET_VALUE_RE = /Bearer\s+[^\s"'<>]+|sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|https?:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9_-]{16,}|https?:\/\/discord(?:app)?\.com\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9._-]{40,}|ya29\.[A-Za-z0-9._-]{20,}/i;

const SECRET_ASSIGNMENT_RE = /(?:^|[\s,{;?&"'])["']?(?:[A-Za-z_][A-Za-z0-9._-]*[_-])?(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|x[-_]amz[-_](?:security[-_]token|credential|signature)|session[-_]?token|signature|sig|client[_-]?(?:id[_-]?)?secret|access[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s"',}\]]+)/i;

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
export function redactToolEventValue(value: unknown, key = '', depth = 0): unknown {
  if (key && !TOKEN_COUNT_KEYS.has(key) && SECRET_KEY_RE.test(key)) return REDACTED_TOOL_EVENT_VALUE;

  if (typeof value === 'string') {
    return containsCredential(value) ? REDACTED_TOOL_EVENT_VALUE : value;
  }
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (depth > DEPTH_LIMIT) return '[nested content omitted]';

  if (Array.isArray(value)) {
    return value.slice(0, ARRAY_LIMIT).map((entry) => redactToolEventValue(entry, key, depth + 1));
  }

  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => [
        entryKey,
        redactToolEventValue(entryValue, entryKey, depth + 1),
      ]),
    );
  }

  return String(value);
}
