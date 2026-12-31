/**
 * ACP renderer error redaction.
 *
 * Error text can originate in local agent binaries, provider CLIs or
 * discovery output. Keep ordinary errors useful, but never render
 * credential-shaped material or private-key blocks.
 */
const TOKEN_RE = /Bearer\s+[^\s"'<>]+|sk-[A-Za-z0-9_-]{4,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}/i;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/i;
const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;
const SECRET_ASSIGNMENT_RE = /(?:^|[\s,{;?&"'])[\w.-]*(?:api[_-]?(?:key|token)|apikey|access[_-]?(?:key|token)|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key|session[_-]?token|signature|passphrase|credential)[\w.-]*["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s"',}\]]+)/i;

export const REDACTED_ACP_CONTROL_ERROR = 'Sensitive details were hidden for safety.';

export function redactAcpControlError(value: unknown, redactedMessage = REDACTED_ACP_CONTROL_ERROR): string {
  const message = typeof value === 'string' ? value : String(value ?? '');
  if (
    TOKEN_RE.test(message) ||
    JWT_RE.test(message) ||
    PRIVATE_KEY_RE.test(message) ||
    URL_USERINFO_RE.test(message) ||
    SECRET_ASSIGNMENT_RE.test(message)
  ) return redactedMessage;
  return message;
}

/** Normalize unknown IPC/CLI rejection shapes before display-only ACP redaction. */
export function safeAcpControlError(error: unknown, fallback: string, redactedMessage = REDACTED_ACP_CONTROL_ERROR): string {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : fallback;
  return redactAcpControlError(message.trim() ? message : fallback, redactedMessage);
}
