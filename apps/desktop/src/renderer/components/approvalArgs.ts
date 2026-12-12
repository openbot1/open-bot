/**
 * Safe argument editing for approval cards.
 *
 * The coordinator sends raw call arguments for execution plus a separately
 * redacted summary for display. Keep credential-shaped values out of the
 * editable JSON surface while preserving unchanged values on submission.
 */
export const REDACTED_SECRET_VALUE = '<redacted>';

const SECRET_KEY_RE = /api[_-]?key|token|secret|password|passwd|auth|bearer|private[_-]?key/i;

/** Return a renderer-safe copy; the input object is never mutated. */
export function maskApprovalArgs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => maskApprovalArgs(entry));
  if (value !== null && typeof value === 'object') {
    const masked: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      masked[key] = SECRET_KEY_RE.test(key) ? REDACTED_SECRET_VALUE : maskApprovalArgs(entry);
    }
    return masked;
  }
  return value;
}

/**
 * Reattach only original secret values whose redaction placeholder is still
 * unchanged. A user-supplied replacement is respected, and omitted fields
 * stay omitted.
 */
export function restoreRedactedApprovalArgs(edited: unknown, original: unknown): unknown {
  if (Array.isArray(edited)) {
    const originalArray = Array.isArray(original) ? original : [];
    return edited.map((entry, index) => restoreRedactedApprovalArgs(entry, originalArray[index]));
  }
  if (edited !== null && typeof edited === 'object') {
    const editedRecord = edited as Record<string, unknown>;
    const originalRecord = original !== null && typeof original === 'object' && !Array.isArray(original)
      ? original as Record<string, unknown>
      : {};
    const restored: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(editedRecord)) {
      if (
        SECRET_KEY_RE.test(key)
        && entry === REDACTED_SECRET_VALUE
        && Object.prototype.hasOwnProperty.call(originalRecord, key)
      ) {
        restored[key] = originalRecord[key];
      } else {
        restored[key] = restoreRedactedApprovalArgs(entry, originalRecord[key]);
      }
    }
    return restored;
  }
  return edited;
}
