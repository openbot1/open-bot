import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EventStreamBucketView,
  EventStreamSummaryView,
  RunLogEventView,
  RunLogMetaView,
} from '../types';
import { useT } from '../i18n/useT';
import { redactToolEventValue } from './toolEventRedaction';

/**
 * Event-stream viewer (v1.03) — the cross-run lens over the
 * event-sourced run log.
 *
 * Left: run list (newest first). Main: a text/type filter over the
 * events of the selected runs, a summary (counts per type, errors,
 * tokens, tool calls), per-minute buckets (burst shape), and the
 * newest events first. Core sanitises persisted event payloads; the renderer
 * also applies display-only credential redaction as defense in depth before
 * showing payload previews. Data flows over IPC `runlog:list` +
 * `runlog:event-stream` (see main.ts) — this view reads no T1 code directly.
 */

async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

interface Props {
  onBack: () => void;
}

const ALL_TYPES = [
  'run.started',
  'run.prompt',
  'model.response',
  'tool.call',
  'tool.result',
  'file.change',
  'compile.error',
  'run.paused',
  'run.resumed',
  'run.forked',
  'run.completed',
  'run.failed',
  'run.aborted',
  'approval.request',
  'approval.decision',
  'checkpoint.saved',
] as const;

export default function EventStreamView({ onBack }: Props) {
  const t = useT();
  const [runs, setRuns] = useState<RunLogMetaView[]>([]);
  const [selectedRunIds, setSelectedRunIds] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [text, setText] = useState('');
  const [events, setEvents] = useState<RunLogEventView[]>([]);
  const [summary, setSummary] = useState<EventStreamSummaryView | null>(null);
  const [buckets, setBuckets] = useState<EventStreamBucketView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestGenerationRef = useRef(0);

  const loadRuns = useCallback(async () => {
    try {
      const list = await callOpenBot<RunLogMetaView[]>('runlog:list', 'listRunLogs');
      if (list) setRuns(list);
    } catch {
      // Runs are best-effort; the stream still works with no filter.
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const loadStream = useCallback(async () => {
    const generation = ++requestGenerationRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await callOpenBot<{
        events: RunLogEventView[];
        summary: EventStreamSummaryView;
        buckets: EventStreamBucketView[];
      }>('runlog:event-stream', 'readEventStream', {
        ...(selectedRunIds.length > 0 ? { runIds: selectedRunIds } : {}),
        ...(typeFilter ? { types: [typeFilter] } : {}),
        ...(text.trim() ? { text: text.trim() } : {}),
        limit: 500,
      });
      if (generation !== requestGenerationRef.current) return;
      if (!result) {
        setError(t('eventStream.loadError'));
        return;
      }
      setEvents(result.events);
      setSummary(result.summary);
      setBuckets(result.buckets);
    } catch (err) {
      if (generation !== requestGenerationRef.current) return;
      setError(String(redactToolEventValue((err as Error).message || t('eventStream.loadError'))));
    } finally {
      if (generation === requestGenerationRef.current) setLoading(false);
    }
  }, [selectedRunIds, typeFilter, text, t]);

  useEffect(() => {
    void loadStream();
    return () => {
      requestGenerationRef.current += 1;
    };
  }, [loadStream]);

  function toggleRun(runId: string) {
    setSelectedRunIds((prev) =>
      prev.includes(runId) ? prev.filter((id) => id !== runId) : [...prev, runId],
    );
  }

  const maxBucket = buckets.reduce((m, b) => Math.max(m, b.count), 0);

  return (
    <div className="panel event-stream-view">
      <header className="event-stream-heading">
        <div className="event-stream-heading-copy">
          <h2 className="event-stream-title">{t('eventStream.title')}</h2>
          <p className="event-stream-subtitle">{t('eventStream.subtitle')}</p>
        </div>
        <div className="row event-stream-heading-actions">
          <button className="btn secondary" onClick={onBack}>{t('marketplace.back')}</button>
          <button className="btn secondary" onClick={() => void loadStream()} disabled={loading}>{t('fleet.refresh')}</button>
        </div>
      </header>

      <div className="row event-stream-filters">
        <input
          type="search"
          aria-label={t('eventStream.textPlaceholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('eventStream.textPlaceholder')}
          className="event-stream-search"
        />
        <label className="event-stream-type-filter">
          {t('eventStream.typeLabel')}{' '}
          <select className="event-stream-type-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">{t('eventStream.typeAll')}</option>
            {ALL_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
      </div>

      {runs.length > 0 && (
        <div className="event-stream-run-filter">
          <strong className="event-stream-section-title">{t('eventStream.runs')}</strong>
          <div className="row event-stream-run-chips">
            {runs.slice(0, 12).map((run) => (
              <button
                key={run.runId}
                className={`btn secondary event-stream-run-chip${selectedRunIds.includes(run.runId) ? ' is-selected' : ''}`}
                aria-pressed={selectedRunIds.includes(run.runId)}
                onClick={() => toggleRun(run.runId)}
              >
                {String(redactToolEventValue(run.title ?? run.runId.slice(0, 8)))} · {run.status}
              </button>
            ))}
          </div>
          {selectedRunIds.length === 0 && (
            <div className="event-stream-all-runs">{t('eventStream.allRuns')}</div>
          )}
        </div>
      )}

      {loading && <p className="event-stream-message" role="status" aria-live="polite" aria-atomic="true">{t('marketplace.loading')}</p>}
      {error && <p className="event-stream-message is-error" role="alert">{error}</p>}

      <div className="event-stream-data" aria-busy={loading}>

      {!loading && !error && summary && (
        <section className="event-stream-summary">
          <div className="event-stream-summary-stats" role="status" aria-live="polite" aria-atomic="true">
            {t('eventStream.total', { count: summary.total })} ·{' '}
            {t('eventStream.runsCount', { count: summary.runs })} ·{' '}
            {t('eventStream.errors', { count: summary.errors })} ·{' '}
            {t('eventStream.toolCalls', { count: summary.toolCalls })} ·{' '}
            {t('eventStream.tokens', { count: summary.tokensUsed })}
          </div>
          <div className="event-stream-type-breakdown">
            {Object.entries(summary.byType)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 8)
              .map(([type, count]) => `${type}: ${count}`)
              .join(' · ')}
          </div>
          {buckets.length > 0 && (
            <div className="event-stream-buckets">
              {buckets.map((b) => (
                <div key={b.at} className="event-stream-bucket">
                  <span className="event-stream-bucket-time">
                    {new Date(b.at).toLocaleTimeString()}
                  </span>
                  <div className="event-stream-bucket-track">
                    <span
                      className={`event-stream-bucket-fill${b.errors > 0 ? ' has-errors' : ''}`}
                      style={{
                        width: `${maxBucket === 0 ? 0 : Math.round((b.count / maxBucket) * 100)}%`,
                        minWidth: b.count > 0 ? 4 : 0,
                      }}
                    />
                  </div>
                  <span className="event-stream-bucket-count">
                    {b.count}
                    {b.errors > 0 ? ` (${b.errors} ${t('eventStream.errorsShort')})` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && !error && events.length === 0 && <p className="event-stream-empty">{t('eventStream.noEvents')}</p>}
      {!loading &&
        !error &&
        events
          .slice(-100)
          .reverse()
          .map((event) => (
            <article key={`${event.runId}:${event.seq}`} className="event-stream-event">
              <div className="event-stream-event-heading">
                <strong className="event-stream-event-type">{event.type}</strong>
                <span className="event-stream-event-meta">
                  #{event.seq} · {event.runId.slice(0, 8)} · {new Date(event.at).toLocaleTimeString()}
                </span>
              </div>
              <p className="event-stream-event-payload">
                {JSON.stringify(redactToolEventValue(event.payload)).slice(0, 300)}
              </p>
            </article>
          ))}
      </div>
    </div>
  );
}
