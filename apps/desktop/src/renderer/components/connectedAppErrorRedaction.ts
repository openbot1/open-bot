/**
 * Display-boundary redaction for Connected Apps and Composio error strings.
 *
 * Hook/IPC values remain unchanged for execution and diagnostics. Only the
 * string copied into renderer text nodes is sanitized.
 */
const REDACTED = '<redacted>';
const MAX_ERROR_DISPLAY_LENGTH = 1_000;

const SECRET_VALUE_PATTERNS = [
  /Bearer\\s+[^\\s\"'<>]+/gi,
  /\\b(?:sk|xai|gh[pousr]|github_pat|glpat|xox[baprs]|xapp|sk_(?:live|test)|AIza|npm|AKIA|ASIA|hf|pypi|dckr_pat|cmp)_[A-Za-z0-9_-]{8,}/gi,
  /\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b/g,
];
const SECRET_ASSIGNMENT_RE = /((?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key|credential|cookie|passphrase)\\s*[:=]\\s*)(?:\"[^\"]*\"|'[^']*'|[^\\s\"',;]+)/gi;
const URL_USERINFO_RE = /\\b([a-z][a-z0-9+.-]*:\\/\\/)[^/@\\s]+@/gi;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi;
const ABSOLUTE_PATH_RE = /(?:\\b[A-Za-z]:[\\/](?:[^\\s\"'<>),;]+)|(?:\\\\\\\\[^\\\\/\\s]+[\\/][^\\\\/\\s]+[\\/][^\\s\"'<>),;]+)|(?:\\/(?:Users|home|root|private|tmp|var|opt|mnt|etc|Volumes|Applications|workspace|workspaces)\\/[^\\s\"'<>),;]+)/gi;

/** Return a safe string for display; never use this value for IPC or execution. */
export function redactConnectedAppError(value: unknown): string {
  if (typeof value !== 'string') return 'Operation failed.';
  let safe = value.trim();
  if (!safe) return '';
  for (const pattern of SECRET_VALUE_PATTERNS) safe = safe.replace(pattern, REDACTED);
  safe = safe.replace(PRIVATE_KEY_BLOCK_RE, '[private key redacted]');
  safe = safe.replace(SECRET_ASSIGNMENT_RE, `$1${REDACTED}`);
  safe = safe.replace(URL_USERINFO_RE, '$1[redacted]@');
  safe = safe.replace(ABSOLUTE_PATH_RE, '[local path redacted]');
  if (safe.length > MAX_ERROR_DISPLAY_LENGTH) {
    safe = `${safe.slice(0, MAX_ERROR_DISPLAY_LENGTH)}…`;
  }
  return safe;
}
