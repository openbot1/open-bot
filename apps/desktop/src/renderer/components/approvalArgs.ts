/**
 * Safe argument editing for approval cards.
 *
 * The coordinator sends raw call arguments for execution plus a separately
 * redacted summary for display. Keep credential-shaped values out of the
 * editable JSON surface while preserving unchanged values on submission.
 */
export const REDACTED_SECRET_VALUE = '<redacted>';

const SECRET_KEY_RE = /api[_-]?key|token|secret|password|passwd|auth|bearer|private[_-]?key/i;
// Match the coordinator's free-form secret fingerprints (Bearer, sk-, xai-).
const SECRET_VALUE_RE = /(Bearer\\s+)[^\\s\"']+|(sk-[A-Za-z0-9_-]{4,})|(xai-[A-Za-z0-9_-]{4,})/;

/** Return a renderer-safe copy; the input object is never mutated. */
export function maskApprovalArgs(value: unknown, key = ''): unknown {
  if (key && SECRET_KEY_RE.test(key)) return REDACTED_SECRET_VALUE;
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
    && (SECRET_KEY_RE.test(key) || (typeof original === 'string' && SECRET_VALUE_RE.test(original)))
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
          SECRET_KEY_RE.test(childKey)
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
