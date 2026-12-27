/**
 * Display-only redaction for potentially credential-bearing values rendered
 * by the desktop UI. This helper does not mutate source objects and must never
 * be used to change tool-execution, IPC, or persistence payloads.
 */
export const REDACTED_DISPLAY_VALUE = '<redacted>';

const SECRET_KEY_RE = /token|secret|password|passwd|pwd|api[-_]?key|access[-_]?key|authorization|(?:^|[-_])auth(?:$|[-_])|^auth(?:token|header|key|credential|secret)$|credential|bearer|session|private|passphrase|cookie|signature|^sig$/i;
const TOKEN_COUNT_KEYS = new Set(['inputTokens', 'outputTokens']);
const ARRAY_LIMIT = 50;
const DEPTH_LIMIT = 4;

// Auth schemes are redacted only when followed by a credential-sized value,
// not prose such as "Bearer token authentication failed".
const SECRET_VALUE_RE = /(?:^|[^A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\\.[A-Za-z0-9_-]{5,}\\.[A-Za-z0-9_-]{5,}(?:$|[^A-Za-z0-9_-])|\\bBearer(?:\\s*[:=]\\s*|\\s+)(?!token\\b|authentication\\b|failed\\b|required\\b)[A-Za-z0-9._~+\\/-]+|\\bBasic(?:\\s*[:=]\\s*|\\s+)(?!authentication\\b|failed\\b|required\\b)[A-Za-z0-9+/=_-]+|ya29\\.[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}/i;

// Assignment matching intentionally requires "=". A colon in normal prose
// ("auth: required") is not a credential assignment.
const SECRET_ASSIGNMENT_RE = /(?:^|[\\s,{;&?#])["']?(?:x[-_](?:[a-z0-9]+[-_])*)?(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?(?:token)?|refresh[_-]?token|token|secret|password|passwd|pwd|proxy[_-]?authorization|set[-_]?cookie|authorization|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|x[-_]amz[-_](?:security[-_]token|credential|signature)|session(?:[-_]?(?:token|id))?|signature|sig|client[_-]?(?:id[_-]?)?secret|access[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie)["']?\\s*=\\s*(?:"[^"]+"|'[^']+'|[^\\s"',}&\\]#]+)/i;

// "key" is sensitive only as a non-empty query parameter. Empty auth values
// are not credentials; delimiters bound the value so prose after it survives.
// Colon assignments are limited to explicit header/config keys; "auth: required" is prose.\nconst SECRET_COLON_ASSIGNMENT_RE = /(?:^|[\\s,{;&?#])["']?(?:x[-_](?:[a-z0-9]+[-_])*)?(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|password|passwd|pwd|proxy[_-]?authorization|set[-_]?cookie|authorization|private[_-]?key|secret|token|refresh[_-]?token|session[-_]?(?:token|id)|signature|sig|client[_-]?(?:id[_-]?)?secret|access[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie)["']?\\s*:\\s*(?:"[^"]+"|'[^']+'|[^\\s"',}&\\]#]+)/i;\nconst SENSITIVE_QUERY_PARAMETER_RE = /(?:^|[?&#])(?:key|api[_-]?key|access[_-]?token|session[_-]?id|password|auth|session)=([^&#\s]+)/i;
const DISCORD_WEBHOOK_RE = /https?:\/\/[^\s"'<>]*\/api\/webhooks?\/\d{5,}\/[^\s"'<>/?#]{8,}/i;
const GENERIC_WEBHOOK_RE = /https?:\/\/[^\s"'<>]*\/webhooks?\/[^/\s?#]+\/[^/\s?#]{8,}/i;
const SLACK_WEBHOOK_RE = /https?:\/\/hooks\.[^/\s]+\/services\/[A-Z0-9]{3,}\/[^/\s?#]+\/[A-Za-z0-9_-]{8,}/i;
const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/i;

function containsCredential(value: string): boolean {
  return SECRET_VALUE_RE.test(value)
    || SENSITIVE_QUERY_PARAMETER_RE.test(value)
    || SECRET_ASSIGNMENT_RE.test(value)\n    || SECRET_COLON_ASSIGNMENT_RE.test(value)
    || DISCORD_WEBHOOK_RE.test(value)
    || GENERIC_WEBHOOK_RE.test(value)
    || SLACK_WEBHOOK_RE.test(value)
    || URL_USERINFO_RE.test(value)
    || PRIVATE_KEY_BLOCK_RE.test(value);
}

/** Return a safe, non-mutating value for UI display. */
export function redactDisplayValue(value: unknown, key = '', depth = 0): unknown {
  if (key && !TOKEN_COUNT_KEYS.has(key) && SECRET_KEY_RE.test(key)) return REDACTED_DISPLAY_VALUE;

  if (typeof value === 'string') {
    return containsCredential(value) ? REDACTED_DISPLAY_VALUE : value;
  }
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (depth >= DEPTH_LIMIT) return '[nested content omitted]';

  if (Array.isArray(value)) {
    return value.slice(0, ARRAY_LIMIT).map((entry) => redactDisplayValue(entry, key, depth + 1));
  }

  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => [
        entryKey,
        redactDisplayValue(entryValue, entryKey, depth + 1),
      ]),
    );
  }

  return String(value);
}
