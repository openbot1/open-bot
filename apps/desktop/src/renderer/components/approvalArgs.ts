/**
 * Safe argument editing for approval cards.
 *
 * The coordinator sends raw call arguments for execution plus a separately
 * redacted summary for display. Keep credential-shaped values out of the
 * editable JSON surface while preserving unchanged values on submission.
 */
export const REDACTED_SECRET_VALUE = '<redacted>';

const URL_USERINFO_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^/@\s]+@/i;

function hasApprovalSecret(value: string): boolean {
  return SECRET_VALUE_RE.test(value)
    || SECRET_ASSIGNMENT_RE.test(value)
    || PRIVATE_KEY_RE.test(value)
    || URL_USERINFO_RE.test(value);
}

/** Redact a summary string again at the renderer boundary, including truncated JSON. */
export function maskApprovalSummary(summary: string): string {
  if (typeof summary !== 'string') return '{}';
  try {
    return JSON.stringify(maskApprovalArgs(JSON.parse(summary)));
  } catch {
    // Core summaries are intentionally length-limited and may be truncated
    // mid-JSON. If such text contains a credential, hide the whole fragment.
    return hasApprovalSecret(summary) ? REDACTED_SECRET_VALUE : summary;
  }
}

const SECRET_KEY_RE = /api[_-]?key|(?:access|secret)[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|authorization|(?:^|[-_.])auth(?:$|[-_.])|auth(?:entication)?[-_]?(?:token|key|header|credential)|bearer|private[_-]?key|credential|cookie|session(?:[_-]?id)?|jwt|signing[_-]?key|^key$/i;
const NON_SECRET_TOKEN_KEYS = new Set(['inputtokens', 'outputtokens', 'maxtokens', 'tokencount', 'totaltokens', 'tokenlimit', 'tokenbudget']);

function isSecretKey(key: string): boolean {
  return !NON_SECRET_TOKEN_KEYS.has(key.toLowerCase()) && SECRET_KEY_RE.test(key);
}
// Match free-form credentials even when they are embedded in an ordinary
// field such as command, prompt or message. Apply this in the renderer as a
// second boundary because argsSummary is supplied by core.
const SECRET_VALUE_RE = /Bearer\s+[^\s"']+|sk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,}|sk_(?:live|test)_[A-Za-z0-9]{8,}|AIza[0-9A-Za-z_-]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|hf_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|dckr_pat_[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/i;
const SECRET_ASSIGNMENT_RE = /(?:^|[^A-Za-z0-9_])["']?(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|secret|password|passwd|authorization|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|aws[_-]?access[_-]?key[_-]?id|aws[_-]?session[_-]?token|client[_-]?(?:id[_-]?)?secret|access[_-]?key(?:[_-]?id)?|signing[_-]?key|secret[_-]?key|gh[_-]?token|github[_-]?token|passphrase|credentials?|cookie|session(?:[_-]?id)?|key)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s"',}\]]+)/i;
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i;

/** Return a renderer-safe copy; the input object is never mutated. */
export function maskApprovalArgs(value: unknown, key = ''): unknown {
  if (key && isSecretKey(key)) return REDACTED_SECRET_VALUE;
  if (typeof value === 'string') {
    return hasApprovalSecret(value) ? REDACTED_SECRET_VALUE : value;
  }
  if (Array.isArray(value)) return value.map((entry) => maskApprovalArgs(entry, key));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([childKey, entry]) => [
        childKey,
        maskApprovalArgs(entry, childKey),
      ]),
    );
  }
  return value;
}


/**
 * Reattach only original secret values where the redacted field placeholder
 * is still unchanged. A user-supplied replacement is respected, and omitted
 * fields stay omitted.
 */
export function restoreRedactedApprovalArgs(edited: unknown, original: unknown, key = ''): unknown {
  if (
    edited === REDACTED_SECRET_VALUE
    && (isSecretKey(key) || (typeof original === 'string' && hasApprovalSecret(original)))
  ) return original;
  if (Array.isArray(edited)) {
    const originalArray = Array.isArray(original) ? original : [];
    return edited.map((entry, index) => restoreRedactedApprovalArgs(entry, originalArray[index], key));
  }
  if (edited !== null && typeof edited === 'object') {
    const editedRecord = edited as Record<string, unknown>;
    const originalRecord = original !== null && typeof original === 'object' && !Array.isArray(original)
      ? original as Record<string, unknown>
      : {};
    return Object.fromEntries(
      Object.entries(editedRecord).map(([childKey, entry]) => {
        if (
          isSecretKey(childKey)
          && entry === REDACTED_SECRET_VALUE
          && Object.prototype.hasOwnProperty.call(originalRecord, childKey)
        ) {
          return [childKey, originalRecord[childKey]];
        }
        return [childKey, restoreRedactedApprovalArgs(entry, originalRecord[childKey], childKey)];
      }),
    );
  }
  return edited;
}
