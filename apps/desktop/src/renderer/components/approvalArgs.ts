/**
 * Safe argument editing for approval cards.
 *
 * The coordinator sends raw call arguments for execution plus a separately
 * redacted summary for display. Keep credential-shaped values out of the
 * editable JSON surface while preserving unchanged values on submission.
 */
export const REDACTED_SECRET_VALUE = '<redacted>';

const SECRET_KEY_RE = /api[_-]?key|access[_-]?key(?:[_-]?id)?|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|authorization|(?:^|[-_.])auth(?:$|[-_.])|auth(?:entication)?[-_]?(?:token|key|header|credential)|bearer|cookie|session(?:id)?|credential|private[_-]?key|signing[_-]?key|jwt|^key$/i;
const NON_SECRET_TOKEN_KEYS = new Set(['inputtokens', 'outputtokens', 'maxtokens', 'tokencount', 'totaltokens', 'tokenlimit', 'tokenbudget']);

function isSecretKey(key: string): boolean {
  return !NON_SECRET_TOKEN_KEYS.has(key.toLowerCase()) && SECRET_KEY_RE.test(key);
}
// Match free-form credentials under ordinary fields too: Bearer/token fingerprints,
// URL/query and JSON-style assignments, cookies/sessions, and cloud-provider secrets.
const SECRET_VALUE_RE = /Bearer\s+[^\s"'&,;}\]]+|\b(?:sk|xai)-[A-Za-z0-9_-]{4,}\b|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret|password|passwd|cookie|session(?:id)?|aws_secret_access_key|aws_access_key_id|aws_session_token|access[_-]?key(?:[_-]?id)?|key)\b["']?\s*[:=]\s*["']?[^\s"'&,;}\]]+/i;

/** Return a renderer-safe copy; the input object is never mutated. */
export function maskApprovalArgs(value: unknown, key = ''): unknown {
  if (key && isSecretKey(key)) return REDACTED_SECRET_VALUE;
  if (typeof value === 'string') {
    return SECRET_VALUE_RE.test(value) ? REDACTED_SECRET_VALUE : value;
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
    && (isSecretKey(key) || (typeof original === 'string' && SECRET_VALUE_RE.test(original)))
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
