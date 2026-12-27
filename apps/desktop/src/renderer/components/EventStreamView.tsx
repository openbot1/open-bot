import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EventStreamBucketView,
  EventStreamSummaryView,
  RunLogEventView,
  RunLogMetaView,
} from '../types';
import { useLocale, useT } from '../i18n/useT';
import { REDACTED_RUN_REPLAY_VALUE, redactRunReplayPayload, redactRunReplayValue } from './runReplayRedaction';
import { eventPayloadPreview, eventStreamStatusAnnouncement, eventTone, formatEventTimestamp, sanitizeEventStreamBuckets } from './eventStreamPresentation';
import './EventStreamView.css';

async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

interface Props {
  onBack: () => void;
}

const RUNS_PAGE_SIZE = 6;
const MAX_SELECTED_RUNS = 20;
const SEARCH_DEBOUNCE_MS = 250;

const ALL_TYPES = [
  'run.started', 'run.prompt', 'model.response', 'tool.call', 'tool.result', 'file.change',
  'compile.error', 'run.paused', 'run.resumed', 'run.forked', 'run.completed', 'run.failed',
  'run.aborted', 'approval.request', 'approval.decision', 'checkpoint.saved', 'event.redacted',
  'run.compacted', 'stuck.detected', 'reasoning.block', 'stuck.recovered',
] as const;


const EVENT_TYPE_LABEL_KEYS: Record<string, string> = {
  'run.started': 'eventStream.eventType.runStarted',
  'run.prompt': 'eventStream.eventType.runPrompt',
  'model.response': 'eventStream.eventType.modelResponse',
  'tool.call': 'eventStream.eventType.toolCall',
  'tool.result': 'eventStream.eventType.toolResult',
  'file.change': 'eventStream.eventType.fileChange',
  'compile.error': 'eventStream.eventType.compileError',
  'run.paused': 'eventStream.eventType.runPaused',
  'run.resumed': 'eventStream.eventType.runResumed',
  'run.forked': 'eventStream.eventType.runForked',
  'run.completed': 'eventStream.eventType.runCompleted',
  'run.failed': 'eventStream.eventType.runFailed',
  'run.aborted': 'eventStream.eventType.runAborted',
  'approval.request': 'eventStream.eventType.approvalRequest',
  'approval.decision': 'eventStream.eventType.approvalDecision',
  'checkpoint.saved': 'eventStream.eventType.checkpointSaved',
  'event.redacted': 'eventStream.eventType.eventRedacted',
  'run.compacted': 'eventStream.eventType.runCompacted',
  'stuck.detected': 'eventStream.eventType.stuckDetected',
  'reasoning.block': 'eventStream.eventType.reasoningBlock',
  'stuck.recovered': 'eventStream.eventType.stuckRecovered',
};

function eventTypeLabel(t: ReturnType<typeof useT>, type: string): string {
  return t(EVENT_TYPE_LABEL_KEYS[type] ?? 'eventStream.eventType.unknown');
}

interface EventStreamResult {
  events: RunLogEventView[];
  summary: EventStreamSummaryView;
  buckets: EventStreamBucketView[];
}

function runStatusLabel(t: ReturnType<typeof useT>, status: RunLogMetaView['status']): string {
  switch (status) {
    case 'running': return t('eventStream.status.running');
    case 'paused': return t('eventStream.status.paused');
    case 'completed': return t('eventStream.status.completed');
    case 'failed': return t('eventStream.status.failed');
    case 'aborted': return t('eventStream.status.aborted');
    case 'forked': return t('eventStream.status.forked');
    default: return t('eventStream.status.unknown');
  }
}

function runTitleLabel(t: ReturnType<typeof useT>, title?: string): string {
  if (typeof title !== 'string' || title.trim().length === 0) return t('eventStream.unnamedRun');
  const safeTitle = redactRunReplayValue(title);
  if (safeTitle === REDACTED_RUN_REPLAY_VALUE) return t('eventStream.hiddenRunTitle');
  return typeof safeTitle === 'string' && safeTitle.trim().length > 0
    ? safeTitle
    : t('eventStream.unnamedRun');
}

export default function EventStreamView({ onBack }: Props) {
  const t = useT();
  const locale = useLocale();
  const [runs, setRuns] = useState<RunLogMetaView[]>([]);
  const [visibleRunCount, setVisibleRunCount] = useState(RUNS_PAGE_SIZE);
  const [selectedRunIds, setSelectedRunIds] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [text, setText] = useState('');
  const [settledText, setSettledText] = useState('');
  const [events, setEvents] = useState<RunLogEventView[]>([]);
  const [summary, setSummary] = useState<EventStreamSummaryView | null>(null);
  const [buckets, setBuckets] = useState<EventStreamBucketView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const runsRequestId = useRef(0);
  const streamRequestId = useRef(0);

  const loadRuns = useCallback(async () => {
    const requestId = ++runsRequestId.current;
    try {
      const list = await callOpenBot<RunLogMetaView[]>('runlog:list', 'listRunLogs');
      if (requestId !== runsRequestId.current || !Array.isArray(list)) return;
      setRuns(list);
    } catch {
      // The event stream remains useful when run metadata is temporarily unavailable.
    }
  }, []);

  useEffect(() => {
    void loadRuns();
    return () => {
      runsRequestId.current += 1;
    };
  }, [loadRuns]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setSettledText(text), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, [text]);

  const loadStream = useCallback(async () => {
    const requestId = ++streamRequestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await callOpenBot<EventStreamResult>('runlog:event-stream', 'readEventStream', {
        ...(selectedRunIds.length > 0 ? { runIds: selectedRunIds } : {}),
        ...(typeFilter ? { types: [typeFilter] } : {}),
        ...(settledText.trim() ? { text: settledText.trim() } : {}),
        limit: 500,
      });
      if (requestId !== streamRequestId.current) return;
      if (!result || !Array.isArray(result.events) || !result.summary || !Array.isArray(result.buckets)) {
        setEvents([]);
        setSummary(null);
        setBuckets([]);
        setError(t('eventStream.loadError'));
        return;
      }
      setEvents(result.events);
      setSummary(result.summary);
      setBuckets(sanitizeEventStreamBuckets(result.buckets));
    } catch {
      if (requestId !== streamRequestId.current) return;
      setEvents([]);
      setSummary(null);
      setBuckets([]);
      // Do not echo arbitrary IPC error text into the renderer.
      setError(t('eventStream.loadError'));
    } finally {
      if (requestId === streamRequestId.current) setLoading(false);
    }
  }, [selectedRunIds, typeFilter, settledText, t]);

  useEffect(() => {
    void loadStream();
    return () => {
      streamRequestId.current += 1;
    };
  }, [loadStream]);

  function toggleRun(runId: string) {
    setSelectedRunIds((previous) => {
      if (previous.includes(runId)) return previous.filter((id) => id !== runId);
      if (previous.length >= MAX_SELECTED_RUNS) return previous;
      return [...previous, runId];
    });
  }

  const recentRuns = runs.slice(0, visibleRunCount);
  const recentRunIds = new Set(recentRuns.map((run) => run.runId));
  const selectedRunsOutsidePage = runs.filter(
    (run) => selectedRunIds.includes(run.runId) && !recentRunIds.has(run.runId),
  );
  const visibleRuns = [...recentRuns, ...selectedRunsOutsidePage];
  const runTitlesById = new Map(runs.map((run) => [run.runId, runTitleLabel(t, run.title)]));
  const maxBucket = buckets.reduce((maximum, bucket) => Math.max(maximum, bucket.count), 0);
  const metrics = summary
    ? [
        { label: t('eventStream.eventsLabel'), value: summary.total, tone: 'neutral' },
        { label: t('eventStream.runsLabel'), value: summary.runs, tone: 'neutral' },
        { label: t('eventStream.errorsLabel'), value: summary.errors, tone: 'danger' },
        { label: t('eventStream.toolCallsLabel'), value: summary.toolCalls, tone: 'neutral' },
        { label: t('eventStream.tokensLabel'), value: summary.tokensUsed, tone: 'neutral' },
      ]
    : [];
  const statusAnnouncement = eventStreamStatusAnnouncement(loading, error ? null : summary, locale, t);

  return (
    <main className="panel event-stream-view" data-testid="event-stream-view" aria-labelledby="event-stream-title">
      <header className="event-stream-header">
        <button type="button" className="btn secondary event-stream-back" onClick={onBack}>
          {t('marketplace.back')}
        </button>
        <div className="event-stream-heading-copy">
          <h2 id="event-stream-title">{t('eventStream.title')}</h2>
          <p>{t('eventStream.subtitle')}</p>
        </div>
        <div className="event-stream-header__actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              void loadRuns();
              void loadStream();
            }}
            disabled={loading}
          >
            {t('fleet.refresh')}
          </button>
        </div>
      </header>

      <section className="event-stream-filters" aria-label={t('eventStream.subtitle')}>
        <label className="event-stream-field">
          <span>{t('eventStream.textPlaceholder')}</span>
          <input
            type="search"
            maxLength={256}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label={t('eventStream.textPlaceholder')}
            data-testid="event-stream-search"
          />
        </label>
        <label className="event-stream-field event-stream-field--type">
          <span>{t('eventStream.typeLabel')}</span>
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            aria-label={t('eventStream.typeLabel')}
            data-testid="event-stream-type-filter"
          >
            <option value="">{t('eventStream.typeAll')}</option>
            {ALL_TYPES.map((type) => (
              <option key={type} value={type}>{eventTypeLabel(t, type)}</option>
            ))}
          </select>
        </label>
      </section>

      {runs.length > 0 && (
        <section className="event-stream-runs" aria-labelledby="event-stream-runs-title">
          <div className="event-stream-section-heading">
            <h3 id="event-stream-runs-title">{t('eventStream.runs')}</h3>
            <span className="event-stream-section-heading__hint">
              {selectedRunIds.length === 0
                ? t('eventStream.allRuns')
                : t('eventStream.runsCount', { count: String(selectedRunIds.length) })}
            </span>
          </div>
          <p className="event-stream-section-heading__hint" id="event-stream-run-selection-limit">
            {t('eventStream.selectionLimit', { count: String(MAX_SELECTED_RUNS) })}
          </p>
          <div className="event-stream-run-list" role="group" aria-label={t('eventStream.runs')} aria-describedby="event-stream-run-selection-limit">
            {visibleRuns.map((run) => {
              const selected = selectedRunIds.includes(run.runId);
              return (
                <button
                  key={run.runId}
                  type="button"
                  className="event-stream-run-chip"
                  data-testid="event-stream-run-chip"
                  aria-pressed={selected}
                  disabled={!selected && selectedRunIds.length >= MAX_SELECTED_RUNS}
                  onClick={() => toggleRun(run.runId)}
                >
                  <span className="event-stream-run-chip__title" data-testid={typeof run.title === 'string' && run.title.trim().length === 0 ? 'event-stream-run-chip-unnamed-title' : undefined}>{runTitleLabel(t, run.title)}</span>
                  <span className="event-stream-run-chip__meta">
                    {runStatusLabel(t, run.status)} · {run.eventCount}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="event-stream-run-pagination">
            <span className="event-stream-section-heading__hint" role="status">
              {t('eventStream.runRange', { shown: String(visibleRuns.length), total: String(runs.length) })}
            </span>
            <div className="event-stream-run-pagination__actions">
              {visibleRunCount > RUNS_PAGE_SIZE && (
                <button type="button" className="btn secondary" data-testid="event-stream-show-fewer-runs"
                  onClick={() => setVisibleRunCount(RUNS_PAGE_SIZE)}>
                  {t('eventStream.showFewerRuns')}
                </button>
              )}
              {visibleRunCount < runs.length && (
                <button type="button" className="btn secondary" data-testid="event-stream-show-older-runs"
                  onClick={() => setVisibleRunCount((current) => Math.min(current + RUNS_PAGE_SIZE, runs.length))}>
                  {t('eventStream.showOlderRuns')}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      <p className="event-stream-announcement" role="status" aria-live="polite" aria-atomic="true">{statusAnnouncement}</p>
      {loading && <p className="event-stream-feedback" aria-hidden="true">{t('marketplace.loading')}</p>}
      {error && <p className="event-stream-feedback event-stream-feedback--error" role="alert" data-testid="event-stream-error">{error}</p>}

      {summary && !error && (
        <div className="event-stream-data" aria-busy={loading}>
          <section className="event-stream-overview" aria-label={t('eventStream.subtitle')} data-testid="event-stream-overview">
            <div className="event-stream-metrics">
              {metrics.map((metric) => (
                <article
                  key={metric.label}
                  className="event-stream-metric"
                  data-tone={metric.tone ?? 'neutral'}
                >
                  <span className="event-stream-metric__value">{metric.value.toLocaleString(locale)}</span>
                  <span className="event-stream-metric__label">{metric.label}</span>
                </article>
              ))}
            </div>
  
            {Object.keys(summary.byType).length > 0 && (
              <div className="event-stream-type-summary">
                {Object.entries(summary.byType)
                  .sort((left, right) => right[1] - left[1])
                  .slice(0, 8)
                  .map(([type, count]) => (
                    <span className="event-stream-type-summary__item" key={type}>
                      <span className="event-stream-type-summary__name">{eventTypeLabel(t, type)}</span>
                      <strong>{count.toLocaleString(locale)}</strong>
                    </span>
                  ))}
              </div>
            )}
  
            {buckets.length > 0 && (
              <section className="event-stream-activity" aria-labelledby="event-stream-activity-title">
                <div className="event-stream-section-heading">
                  <h3 id="event-stream-activity-title">{t('eventStream.activityLabel')}</h3>
                  <span className="event-stream-section-heading__hint">
                    {summary.firstAt && summary.lastAt
                      ? formatEventTimestamp(locale, summary.firstAt) + ' — ' + formatEventTimestamp(locale, summary.lastAt)
                      : ''}
                  </span>
                </div>
                <ul className="event-stream-buckets">
                  {buckets.map((bucket) => (
                    <li className="event-stream-bucket" key={bucket.at}>
                      <time dateTime={new Date(bucket.at).toISOString()}>
                        {formatEventTimestamp(locale, bucket.at)}
                      </time>
                      <div
                        className="event-stream-bucket__track"
                        role="img"
                        aria-label={
                          formatEventTimestamp(locale, bucket.at) + ', ' +
                          t('eventStream.total', { count: String(bucket.count) }) + ', ' +
                          t('eventStream.errors', { count: String(bucket.errors) })
                        }
                      >
                        <span
                          className="event-stream-bucket__fill"
                          aria-hidden="true"
                          style={{ width: (maxBucket > 0 ? Math.round((bucket.count / maxBucket) * 100) : 0) + '%' }}
                        />
                        {bucket.errors > 0 && (
                          <span
                            className="event-stream-bucket__errors"
                            aria-hidden="true"
                            style={{ width: (bucket.errors / Math.max(bucket.count, 1) * 100) + '%' }}
                          />
                        )}
                      </div>
                      <span className="event-stream-bucket__counts">
                        {bucket.count.toLocaleString(locale)}
                        {bucket.errors > 0 && (
                          <span className="event-stream-bucket__error-count">
                            {bucket.errors.toLocaleString(locale)} {t('eventStream.errorsShort')}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </section>

          {events.length === 0 && (
            <div className="event-stream-empty" data-testid="event-stream-empty">
              <h3>{t('eventStream.noEvents')}</h3>
            </div>
          )}

          {events.length > 0 && (
            <section className="event-stream-events" aria-labelledby="event-stream-events-title">
              <div className="event-stream-section-heading">
                <h3 id="event-stream-events-title">{t('eventStream.eventsLabel')}</h3>
                <span className="event-stream-section-heading__hint">
                  {t('eventStream.total', { count: String(events.length) })}
                </span>
              </div>
              <ol className="event-stream-event-list" data-testid="event-stream-event-list">
                {events.slice(-100).reverse().map((event) => {
                  const tone = eventTone(event.type);
                  return (
                    <li key={event.runId + ':' + event.seq}>
                      <article
                        className="event-stream-event"
                        data-testid="event-stream-event"
                        data-event-type={event.type}
                        data-tone={tone}
                      >
                        <div className="event-stream-event__heading">
                          <span className="event-stream-event__type" data-tone={tone}>{eventTypeLabel(t, event.type)}</span>
                          <time dateTime={event.at}>{formatEventTimestamp(locale, event.at)}</time>
                        </div>
                        <div className="event-stream-event__meta">
                          <span className="event-stream-event__run-title" data-testid="event-stream-event-run-title">
                            {runTitlesById.get(event.runId) ?? t('eventStream.unnamedRun')}
                          </span>
                          <span>#{event.seq}</span>
                        </div>
                        <pre className="event-stream-event__payload">
                          <code>{eventPayloadPreview(redactRunReplayPayload(event.payload))}</code>
                        </pre>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
