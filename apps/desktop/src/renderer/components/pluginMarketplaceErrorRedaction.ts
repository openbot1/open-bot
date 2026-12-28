const REDACTED = '<redacted>';
const SECRET_VALUE_RE = /(?:^|[^A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:$|[^A-Za-z0-9_-])|Bearer\s+[^\s"'<>]+|sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})/i;
const SECRET_ASSIGNMENT_RE = /(?:^|[\s,{;?"'])[\"']?(?:x[-_](?:[a-z0-9]+[-_])*)?(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|proxy[_-]?authorization|set[-_]?cookie|authorization|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|x[-_]amz[-_](?:security[-_]token|credential|signature)|session[-_]?(?:token|id)|signature|sig|client[_-]?(?:id[_-]?)?secret|access[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie)[\"']?\s*[:=]\s*(?:\"[^\"]*\"|'[^']*'|[^\s\"',}\]]+)/i;
const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const PRIVATE_KEY_BLOCK_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/i;
const QUERY_KEY_RE = /(?:^|[?&])key\s*=\s*[^&#\s]+/i;

function containsCredential(message: string): boolean {
  return SECRET_VALUE_RE.test(message)
    || /(?:^|[?&])key\s*=\s*[^&#]*\S[^&#]*/i.test(message)
    || SECRET_ASSIGNMENT_RE.test(message)
    || URL_USERINFO_RE.test(message)
    || PRIVATE_KEY_BLOCK_RE.test(message)
    || QUERY_KEY_RE.test(message);
}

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
  return containsCredential(message) ? REDACTED : message;
}
