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


export interface SafeEventStreamBucket {
  at: number;
  count: number;
  errors: number;
}

/** Drop malformed/out-of-range IPC buckets before any Date or layout work. */
export function sanitizeEventStreamBuckets(value: unknown): SafeEventStreamBucket[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const safe: SafeEventStreamBucket[] = [];
  for (const candidate of value.slice(0, 500)) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) continue;
    const bucket = candidate as Record<string, unknown>;
    const at = bucket.at;
    const count = bucket.count;
    const errors = bucket.errors;
    if (typeof at !== 'number' || !Number.isSafeInteger(at) || !Number.isFinite(new Date(at).getTime())
      || at % 60_000 !== 0 || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0
      || typeof errors !== 'number' || !Number.isSafeInteger(errors) || errors < 0 || errors > count
      || seen.has(at)) continue;
    seen.add(at);
    safe.push({ at, count, errors });
  }
  return safe;
}

export interface EventStreamAnnouncementSummary {
  total: number;
  runs: number;
  errors: number;
  toolCalls: number;
  tokensUsed: number;
}

/** Keep a stable live region informed during loading and after a result settles. */
export function eventStreamStatusAnnouncement(
  loading: boolean,
  summary: EventStreamAnnouncementSummary | null,
  locale: string,
  t: (key: string) => string,
): string {
  if (loading) return t('marketplace.loading');
  if (!summary) return '';

  const metrics = [
    { label: 'eventStream.eventsLabel', value: summary.total },
    { label: 'eventStream.runsLabel', value: summary.runs },
    { label: 'eventStream.errorsLabel', value: summary.errors },
    { label: 'eventStream.toolCallsLabel', value: summary.toolCalls },
    { label: 'eventStream.tokensLabel', value: summary.tokensUsed },
  ];
  return metrics
    .map(({ label, value }) => t(label) + ': ' + value.toLocaleString(locale))
    .join('. ');
}
