/**
 * Locale-aware, display-only labels for recorded runs in the Eval Harness picker.
 *
 * Keep picker metadata human-readable and safe: blank titles get a localized
 * fallback, credential-like titles are redacted by the caller, and status
 * enums are never rendered directly.
 */
type Translate = (key: string) => string;
type Redactor = (value: unknown) => unknown;

export function evalRunOptionTitle(t: Translate, title: unknown, redact: Redactor): string {
  const normalized = typeof title === 'string' ? title.trim() : '';
  if (!normalized) return t('runlog.untitledRun');

  const safeTitle = redact(normalized);
  if (typeof safeTitle !== 'string' || safeTitle.trim().length === 0) {
    return t('runlog.untitledRun');
  }

  return safeTitle.trim();
}

export function evalRunOptionStatus(t: Translate, status: unknown): string {
  switch (status) {
    case 'running':
      return t('runlog.status.running');
    case 'paused':
      return t('runlog.status.paused');
    case 'completed':
      return t('runlog.status.completed');
    case 'failed':
      return t('runlog.status.failed');
    case 'aborted':
      return t('runlog.status.aborted');
    case 'forked':
      return t('runlog.status.forked');
    default:
      return t('runlog.status.unknown');
  }
}
