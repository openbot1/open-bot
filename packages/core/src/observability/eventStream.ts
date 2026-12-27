/**
 * Event-stream viewer (observability v3) — cross-run queries over the
 * event-sourced run log.
 *
 * The run log (event-log/, Team T1) stores one append-only JSONL file
 * per run. The replay view reads one run at a time. This module is the
 * cross-run lens: given the events of several runs (already read via
 * the existing `runlog:read` path — this module reads no files and
 * touches no T1 code), it answers what the event-stream viewer asks:
 *
 * - filter by run, type, bot, time window, or free text in the
 *   payload (payloads are already sanitised in core — no secrets,
 *   tool args keep key names only);
 * - summarise: counts per type, per run, error rate, total tokens;
 * - timeline buckets: events per minute, so the viewer can draw the
 *   burst shape of a run without shipping every event to the chart.
 *
 * Everything here is pure functions over `AnyRunEvent[]`, so the
 * renderer can reuse the same code in tests without a store.
 */

import type { AnyRunEvent, RunEventType } from '../event-log/types';

export interface EventStreamFilter {
  /** Only events from these runs (empty/undefined = all). */
  runIds?: string[];
  /** Only these event types (empty/undefined = all). */
  types?: RunEventType[];
  /** Only events whose run started for these bots — needs run meta; see `filterRunEvents`. */
  botIds?: string[];
  /** Only events at or after this ISO time. */
  fromAt?: string;
  /** Only events at or before this ISO time. */
  toAt?: string;
  /** Free text matched against type + a JSON rendering of the payload (case-insensitive). */
  text?: string;
  /** Max events returned (newest last is preserved; the cap trims the oldest). */
  limit?: number;
}

/** Minimal run meta the stream filter needs (from `runlog:list`). */
export interface EventStreamRunMeta {
  runId: string;
  botId: string;
}

/** Per-type counts. */
export interface EventStreamSummary {
  total: number;
  byType: Record<string, number>;
  byRun: Record<string, number>;
  /** Tool results with status 'error' + run.failed/aborted events. */
  errors: number;
  /** Error share of all events (0 when there are none). */
  errorRate: number;
  /** Total input+output tokens summed from model.response events. */
  tokensUsed: number;
  /** Tool calls (tool.call events). */
  toolCalls: number;
  /** Distinct runs present. */
  runs: number;
  firstAt: string | null;
  lastAt: string | null;
}

/** One timeline bucket: events in a minute. */
export interface EventStreamBucket {
  /** Bucket start (epoch ms, minute-aligned). */
  at: number;
  count: number;
  errors: number;
}

function isToolErrorEvent(event: AnyRunEvent): boolean {
  if (event.type === 'run.failed' || event.type === 'run.aborted') return true;
  if (event.type === 'tool.result') {
    const payload = event.payload as { status?: string };
    return payload.status === 'error';
  }
  if (event.type === 'compile.error') return true;
  return false;
}

function eventText(event: AnyRunEvent): string {
  try {
    return `${event.type} ${JSON.stringify(event.payload)}`.toLowerCase();
  } catch {
    return event.type.toLowerCase();
  }
}

/**
 * Read a bounded number of distinct strings from an untrusted renderer payload.
 * The scan budget is deliberately proportional to the output cap, so a crafted
 * IPC array cannot make the main process walk an arbitrarily large input.
 */
export function boundedUniqueStrings(value: unknown, maxItems: number, maxLength: number): string[] {
  if (
    !Array.isArray(value) ||
    !Number.isSafeInteger(maxItems) ||
    maxItems <= 0 ||
    !Number.isSafeInteger(maxLength) ||
    maxLength <= 0
  ) return [];

  const scanLimit = Math.min(value.length, maxItems * 4);
  const seen = new Set<string>();
  const result: string[] = [];
  for (let index = 0; index < scanLimit && result.length < maxItems; index += 1) {
    const candidate: unknown = value[index];
    if (
      typeof candidate !== 'string' ||
      candidate.length === 0 ||
      candidate.length > maxLength ||
      seen.has(candidate)
    ) continue;
    seen.add(candidate);
    result.push(candidate);
  }
  return result;
}


export interface ParsedEventStreamQuery {
  runIds: string[];
  hasRunFilter: boolean;
  types?: RunEventType[];
  fromAt?: string;
  toAt?: string;
  text?: string;
  limit: number;
}

const MAX_EVENT_STREAM_RUNS = 20;
const MAX_EVENT_STREAM_TYPES = 32;
const MAX_EVENT_STREAM_EVENTS = 500;
const MAX_EVENT_STREAM_TEXT_LENGTH = 256;
const MAX_EVENT_STREAM_TIMESTAMP_LENGTH = 40;
const EVENT_STREAM_TYPE_SET = new Set<RunEventType>([
  'run.started', 'run.prompt', 'model.response', 'tool.call', 'tool.result',
  'file.change', 'compile.error', 'run.paused', 'run.resumed', 'run.forked',
  'run.completed', 'run.failed', 'run.aborted', 'approval.request',
  'approval.decision', 'checkpoint.saved', 'event.redacted', 'run.compacted',
  'stuck.detected', 'reasoning.block', 'stuck.recovered',
]);

function parseEventStreamStringList<T extends string>(
  value: unknown,
  maxItems: number,
  maxLength: number,
  allowed?: ReadonlySet<T>,
): T[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems * 4) return null;
  const seen = new Set<string>();
  const result: T[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return null;
    const candidate: unknown = value[index];
    if (typeof candidate !== 'string' || candidate.trim().length === 0 || candidate.length > maxLength) return null;
    if (allowed && !allowed.has(candidate as T)) return null;
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    result.push(candidate as T);
    if (result.length > maxItems) return null;
  }
  return result;
}

function parseEventStreamTimestamp(value: unknown): string | undefined | null {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > MAX_EVENT_STREAM_TIMESTAMP_LENGTH
    || !Number.isFinite(Date.parse(value))) return null;
  return value;
}

/** Parse untrusted renderer IPC input before doing any coordinator or run-log work. */
export function parseEventStreamQuery(value: unknown): ParsedEventStreamQuery | null {
  if (value === undefined || value === null) {
    return { runIds: [], hasRunFilter: false, limit: MAX_EVENT_STREAM_EVENTS };
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  let prototype: object | null;
  try { prototype = Object.getPrototypeOf(value); } catch { return null; }
  if (prototype !== Object.prototype && prototype !== null) return null;

  const record = value as Record<string, unknown>;
  if (record.runIds !== undefined && !Array.isArray(record.runIds)) return null;
  if (record.types !== undefined && !Array.isArray(record.types)) return null;
  if (record.text !== undefined && (typeof record.text !== 'string' || record.text.length > MAX_EVENT_STREAM_TEXT_LENGTH)) return null;

  const runIds = parseEventStreamStringList(record.runIds, MAX_EVENT_STREAM_RUNS, 128);
  if (!runIds) return null;
  const types = parseEventStreamStringList(record.types, MAX_EVENT_STREAM_TYPES, 64, EVENT_STREAM_TYPE_SET);
  if (!types) return null;

  const fromAt = parseEventStreamTimestamp(record.fromAt);
  const toAt = parseEventStreamTimestamp(record.toAt);
  if (fromAt === null || toAt === null) return null;
  if (record.limit !== undefined && (typeof record.limit !== 'number' || !Number.isFinite(record.limit))) return null;
  const requestedLimit = record.limit === undefined ? MAX_EVENT_STREAM_EVENTS : Math.floor(record.limit as number);

  return {
    runIds,
    hasRunFilter: Array.isArray(record.runIds) && record.runIds.length > 0,
    ...(types.length > 0 ? { types } : {}),
    ...(fromAt !== undefined ? { fromAt } : {}),
    ...(toAt !== undefined ? { toAt } : {}),
    ...(typeof record.text === 'string' ? { text: record.text } : {}),
    limit: Math.min(MAX_EVENT_STREAM_EVENTS, Math.max(0, requestedLimit)),
  };
}

/**
 * Filter events. `runMeta` (from `runlog:list`) enables the botIds
 * filter; without it, botIds is ignored (never guessed from events —
 * only `run.started` carries a botId, and not every stream includes it).
 */
export function filterRunEvents(
  events: readonly AnyRunEvent[],
  filter: EventStreamFilter = {},
  runMeta: readonly EventStreamRunMeta[] = [],
): AnyRunEvent[] {
  const runIds = filter.runIds?.length ? new Set(filter.runIds) : null;
  const types = filter.types?.length ? new Set(filter.types) : null;
  const botIds = filter.botIds?.length ? new Set(filter.botIds) : null;
  const botByRun = new Map(runMeta.map((m) => [m.runId, m.botId]));
  const fromAt = filter.fromAt ? Date.parse(filter.fromAt) : NaN;
  const toAt = filter.toAt ? Date.parse(filter.toAt) : NaN;
  const text = filter.text?.trim().toLowerCase() ?? '';
  const words = text.length > 0 ? text.split(/\s+/) : [];
  // Sequence numbers are local to each run, not globally comparable after
  // merging streams. Sort by event timestamp so cross-run timelines and the
  // newest-N window reflect actual chronology.
  const sorted = [...events].sort((a, b) => {
    const leftAt = Date.parse(a.at);
    const rightAt = Date.parse(b.at);
    const leftValid = Number.isFinite(leftAt);
    const rightValid = Number.isFinite(rightAt);
    if (leftValid && rightValid && leftAt !== rightAt) return leftAt - rightAt;
    if (leftValid !== rightValid) return leftValid ? -1 : 1;
    return a.at.localeCompare(b.at) || a.seq - b.seq;
  });
  let out = sorted.filter((event) => {
    if (runIds && !runIds.has(event.runId)) return false;
    if (types && !types.has(event.type)) return false;
    if (botIds) {
      const botId = botByRun.get(event.runId);
      if (botId === undefined || !botIds.has(botId)) return false;
    }
    if (Number.isFinite(fromAt) && Date.parse(event.at) < fromAt) return false;
    if (Number.isFinite(toAt) && Date.parse(event.at) > toAt) return false;
    if (words.length > 0) {
      const haystack = eventText(event);
      if (!words.every((word) => haystack.includes(word))) return false;
    }
    return true;
  });
  if (typeof filter.limit === 'number' && filter.limit >= 0) {
    out = out.slice(Math.max(0, out.length - filter.limit));
  }
  return out;
}

/** Summarise a (filtered) event list. */
export function summarizeEventStream(events: readonly AnyRunEvent[]): EventStreamSummary {
  const byType: Record<string, number> = {};
  const byRun: Record<string, number> = {};
  let errors = 0;
  let tokensUsed = 0;
  let toolCalls = 0;
  let firstAt: string | null = null;
  let lastAt: string | null = null;
  for (const event of events) {
    byType[event.type] = (byType[event.type] ?? 0) + 1;
    byRun[event.runId] = (byRun[event.runId] ?? 0) + 1;
    if (isToolErrorEvent(event)) errors += 1;
    if (event.type === 'tool.call') toolCalls += 1;
    if (event.type === 'model.response') {
      const payload = event.payload as { inputTokens?: number; outputTokens?: number };
      if (typeof payload.inputTokens === 'number') tokensUsed += payload.inputTokens;
      if (typeof payload.outputTokens === 'number') tokensUsed += payload.outputTokens;
    }
    if (firstAt === null || event.at < firstAt) firstAt = event.at;
    if (lastAt === null || event.at > lastAt) lastAt = event.at;
  }
  return {
    total: events.length,
    byType,
    byRun,
    errors,
    errorRate: events.length === 0 ? 0 : errors / events.length,
    tokensUsed,
    toolCalls,
    runs: Object.keys(byRun).length,
    firstAt,
    lastAt,
  };
}

/**
 * Bucket events per minute (minute-aligned epoch ms). Buckets with
 * zero events are omitted — the viewer draws gaps as gaps, not zeros.
 */
export function bucketEventStream(events: readonly AnyRunEvent[]): EventStreamBucket[] {
  const buckets = new Map<number, EventStreamBucket>();
  for (const event of events) {
    const at = Date.parse(event.at);
    if (!Number.isFinite(at)) continue;
    const start = Math.floor(at / 60000) * 60000;
    const bucket = buckets.get(start) ?? { at: start, count: 0, errors: 0 };
    bucket.count += 1;
    if (isToolErrorEvent(event)) bucket.errors += 1;
    buckets.set(start, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.at - b.at);
}

/** The newest N events (for the live-tail pane). Input order is kept. */
export function tailEvents(events: readonly AnyRunEvent[], n: number): AnyRunEvent[] {
  if (n <= 0) return [];
  return [...events].slice(Math.max(0, events.length - n));
}

/** All event types present in a list, in first-seen order. */
export function listEventTypesPresent(events: readonly AnyRunEvent[]): RunEventType[] {
  const seen = new Set<RunEventType>();
  const out: RunEventType[] = [];
  for (const event of events) {
    if (!seen.has(event.type)) {
      seen.add(event.type);
      out.push(event.type);
    }
  }
  return out;
}
