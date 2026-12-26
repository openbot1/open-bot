export type EventTone = 'neutral' | 'success' | 'warning' | 'danger';

export function eventTone(type: string): EventTone {
  if (/(error|failed|aborted)/i.test(type)) return 'danger';
  if (/(approval|paused)/i.test(type)) return 'warning';
  if (/(completed|result)/i.test(type)) return 'success';
  return 'neutral';
}

export function formatEventTimestamp(locale: string, value: string | number): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale || 'en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }
}

export function eventPayloadPreview(payload: unknown, maxChars = 320): string {
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return '';
  }
  if (typeof serialized !== 'string') return '';
  if (serialized.length <= maxChars) return serialized;
  return serialized.slice(0, Math.max(0, maxChars - 1)) + '…';
}
