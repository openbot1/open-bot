/**
 * Display-boundary redaction for Connected Apps and Composio error strings.
 *
 * Hook/IPC values remain unchanged for execution and diagnostics. Only the
 * string copied into renderer text nodes is sanitized.
 */
const REDACTED = '<redacted>';
const MAX_ERROR_DISPLAY_LENGTH = 1_000;

const SECRET_VALUE_PATTERNS = [
  /Bearer\s+[^\s"'<>]+/gi,
  /sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}/gi,
  /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|cmp_[A-Za-z0-9_-]{8,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];
const SECRET_ASSIGNMENT_RE = /((?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key|credential|cookie|passphrase)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s"',;]+)/gi;
const URL_USERINFO_RE = /\b([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi;
const ABSOLUTE_PATH_RE = /(?:\b[A-Za-z]:[\\/](?:[^\s"'<>),;]+)|(?:\\\\[^\\/\s]+[\\/][^\\/\s]+[\\/][^\s"'<>),;]+)|(?:\/(?:Users|home|root|private|tmp|var|opt|mnt|etc|Volumes|Applications|workspace|workspaces)\/[^\s"'<>),;]+)/gi;

/** Return a safe string for display; never use this value for IPC or execution. */
export function redactConnectedAppError(value: unknown): string {
  if (typeof value !== 'string') return 'Operation failed.';
  let safe = value.trim();
  if (!safe) return '';
  for (const pattern of SECRET_VALUE_PATTERNS) safe = safe.replace(pattern, REDACTED);
  safe = safe.replace(PRIVATE_KEY_BLOCK_RE, '[private key redacted]');
  safe = safe.replace(SECRET_ASSIGNMENT_RE, (_match, assignment: string) => assignment + REDACTED);
  safe = safe.replace(URL_USERINFO_RE, '$1[redacted]@');
  safe = safe.replace(ABSOLUTE_PATH_RE, '[local path redacted]');
  if (safe.length > MAX_ERROR_DISPLAY_LENGTH) {
    safe = safe.slice(0, MAX_ERROR_DISPLAY_LENGTH) + '…';
  }
  return safe;
}
