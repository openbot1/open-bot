const REDACTED = '<redacted>';
const SECRET_TOKEN_RE = /\bBearer\s+\S+|\b(?:sk-|xai-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|xapp-|AIza|AKIA|ASIA|npm_|hf_|pypi-|dckr_pat_)[A-Za-z0-9_./+=-]{8,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/i;
const SECRET_ASSIGNMENT_RE = /\b(?:api[_-]?key|api[_-]?token|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|client[_-]?secret|secret[_-]?key|password|passwd|pwd|authorization|private[_-]?key|session(?:[_-]?(?:token|id))?|signature|passphrase|credential|aws[_-]secret[_-]access[_-]key|aws[_-]access[_-]?key[_-]?id|aws[_-]session[_-]?token|set[_-]?cookie|cookie|key)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/i;
const QUERY_KEY_RE = /[?&]key\s*=\s*\S/i;
const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/i;

/** Keep useful ordinary IPC diagnostics while hiding credential-shaped values. */
export function safePluginMarketplaceErrorMessage(error: unknown, fallback: string): string {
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
    return fallback;
  }

  if (!message.trim()) return fallback;
  const sensitive = SECRET_TOKEN_RE.test(message)
    || SECRET_ASSIGNMENT_RE.test(message)
    || QUERY_KEY_RE.test(message)
    || URL_USERINFO_RE.test(message)
    || PRIVATE_KEY_BLOCK_RE.test(message);
  return sensitive ? REDACTED : message;
}
