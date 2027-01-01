/**
 * TraceView — replay one run as a timeline of spans (v0.10, P0-6).
 *
 * The trace list (newest first) comes from IPC `traces:list`; one
 * trace's spans come from `traces:get`. Data is read-only from the
 * local JSONL file in userData — the renderer never writes traces,
 * and spans only carry sanitised summaries, so this screen never
 * sees an API key or token.
 *
 * IPC goes through the `callOpenBot` helper (the SettingsView/TeamView
 * pattern): try the channel name first, then the camelCase spelling;
 * when preload has not exposed the method yet it returns null and
 * the UI reports "unavailable" instead of crashing.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TraceDetailView, TraceSpanView, TraceSummaryView } from '../types';
import { useLocale, useT } from '../i18n/useT';
import { redactTraceError } from './traceErrorRedaction';
import './TraceView.css';

async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}



function formatMs(t: (key: string, params?: Record<string, string>) => string, ms: number | null): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return t('trace.duration.milliseconds', { value: String(ms) });
  return t('trace.duration.seconds', { value: (ms / 1000).toFixed(2) });
}

function traceStatusLabel(t: (key: string) => string, status: string): string {
  switch (status) {
    case 'ok': return t('trace.status.ok');
    case 'error': return t('trace.status.error');
    case 'blocked': return t('trace.status.blocked');
    case 'running': return t('trace.status.running');
    default: return t('trace.status.unknown');
  }
}

function formatTime(locale: string, epochMs: number): string {
  const date = new Date(epochMs);
  if (!Number.isFinite(date.getTime())) return String(epochMs);
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  } catch {
    return date.toLocaleString(locale);
  }
}

function shortId(id: string): string {
  return id.length > 13 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

function spanKindLabel(t: (key: string) => string, kind: TraceSpanView['kind']): string {
  switch (kind) {
    case 'llm': return t('trace.kind.llm');
    case 'router': return t('trace.kind.router');
    case 'tool': return t('trace.kind.tool');
    case 'handoff': return t('trace.kind.handoff');
    case 'guardrail': return t('trace.kind.guardrail');
    case 'approval': return t('trace.kind.approval');
    case 'error': return t('trace.kind.error');
  }
}

interface Props {
  onBack: () => void;
  /** When set, only traces of this bot are listed. */
  botId?: string | null;
}

export default function TraceView({ onBack, botId }: Props) {
  const t = useT();
  const locale = useLocale();
  const [traces, setTraces] = useState<TraceSummaryView[]>([]);
  const [selected, setSelected] = useState<TraceDetailView | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [loadingAnnouncement, setLoadingAnnouncement] = useState('');
  const listRequestId = useRef(0);
  const detailRequestId = useRef(0);
  const mountedRef = useRef(false);
  const pendingListFocusTraceIdRef = useRef<string | null>(null);
  const listButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  // Populate the already-mounted live region after mount and on every list/detail loading transition.
  useEffect(() => {
    setLoadingAnnouncement(loading || detailLoading ? t('trace.loading') : '');
  }, [loading, detailLoading, t]);

  // The selected trace detail replaces the list in the DOM. Restore keyboard
  // focus to the exact row that opened it when returning to the list.
  useLayoutEffect(() => {
    if (selected !== null) return;
    const traceId = pendingListFocusTraceIdRef.current;
    if (!traceId) return;
    const button = listButtonRefs.current.get(traceId);
    if (button?.isConnected) button.focus();
    pendingListFocusTraceIdRef.current = null;
  }, [selected, traces]);

  const loadList = useCallback(async () => {
    const requestId = ++listRequestId.current;
    const isCurrent = () => mountedRef.current && listRequestId.current === requestId;
    setLoading(true);
    try {
      const list = await callOpenBot<TraceSummaryView[]>(
        'traces:list',
        'listTraces',
        botId ? { botId, limit: 100 } : { limit: 100 },
      );
      if (!isCurrent()) return;
      if (list === null) {
        setError(t('trace.unavailable'));
        setTraces([]);
      } else {
        setTraces(list);
        setError('');
      }
    } catch (e) {
      if (!isCurrent()) return;
      setError(String(redactTraceError(e instanceof Error ? e.message : t('trace.loadError'), t('trace.redactedError'))));
      setTraces([]);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [botId, t]);

  useEffect(() => {
    mountedRef.current = true;
    void loadList();
    return () => {
      mountedRef.current = false;
      listRequestId.current += 1;
      detailRequestId.current += 1;
    };
  }, [loadList]);

  useLayoutEffect(() => {
    listRequestId.current += 1;
    detailRequestId.current += 1;
    setDetailLoading(false);
    setSelected(null);
    setTraces([]);
    setLoading(true);
    setError('');
  }, [botId]);

  const openTrace = async (traceId: string) => {
    pendingListFocusTraceIdRef.current = null;
    const requestId = ++detailRequestId.current;
    const isCurrent = () => mountedRef.current && detailRequestId.current === requestId;
    setDetailLoading(true);
    setError('');
    try {
      const detail = await callOpenBot<TraceDetailView>('traces:get', 'getTrace', { traceId });
      if (!isCurrent()) return;
      if (detail === null) {
        setError(t('trace.notFound'));
        setSelected(null);
      } else {
        setSelected(detail);
      }
    } catch (e) {
      if (!isCurrent()) return;
      setError(String(redactTraceError(e instanceof Error ? e.message : t('trace.loadError'), t('trace.redactedError'))));
      setSelected(null);
    } finally {
      if (isCurrent()) setDetailLoading(false);
    }
  };

  const traceStart = selected ? selected.startedAt : 0;
  const traceTotal = selected?.durationMs ?? 0;

  /** v0.33 (P0-6): total tokens of a trace (0 when the trace predates token totals). */
  const totalTokens = (tr: TraceSummaryView | TraceDetailView): number =>
    (tr.totalInputTokens ?? 0) + (tr.totalOutputTokens ?? 0);

  return (
    <main className="panel trace-view" data-testid="trace-view" aria-labelledby="trace-view-title">
      <header className="trace-view__header">
        <button className="btn secondary trace-view__back" onClick={onBack}>{t('trace.back')}</button>
        <div>
          <h2 id="trace-view-title" className="trace-view__title">{t('trace.title')}</h2>
          <p className="trace-view__intro">{t('trace.intro')}</p>
        </div>
      </header>
      <p className="trace-view__loading-announcement" role="status" aria-live="polite" aria-atomic="true" data-testid="trace-loading-announcement">
        {loadingAnnouncement}
      </p>
      {loading && <p className="trace-view__loading" aria-hidden="true">{t('trace.loading')}</p>}
      {error && <p className="error trace-view__error" role="alert" data-testid="trace-load-error">{error}</p>}
      {detailLoading && !selected && (
        <p className="trace-view__loading" aria-hidden="true">{t('trace.loading')}</p>
      )}

      {!selected && !loading && traces.length === 0 && !error && (
        <p className="empty">
          {t('trace.emptyLine1')}
          <br />
          {t('trace.emptyLine2')}
        </p>
      )}

      {!selected && traces.length > 0 && (
        <>
          <div className="row trace-view__list-toolbar">
            <span className="trace-view__count">
              {t('trace.count', { count: String(traces.length) })}
            </span>
            <button className="btn secondary" onClick={() => void loadList()} disabled={loading}>
              {t('trace.refresh')}
            </button>
          </div>
          <ul className="task-list trace-list">
            {traces.map((tr) => (
              <li key={tr.traceId} className="trace-list__item">
                <button
                  type="button"
                  onClick={() => void openTrace(tr.traceId)}
                  className="trace-list__button"
                  ref={(node) => {
                    if (node) listButtonRefs.current.set(tr.traceId, node);
                    else listButtonRefs.current.delete(tr.traceId);
                  }}
                >
                  <div className="row trace-list__heading">
                    <strong>{t('trace.run')} {shortId(tr.runId)}</strong>
                    <span className={`badge ${tr.status === 'ok' ? 'done' : tr.status === 'error' ? 'failed' : 'running'}`}>
                      {traceStatusLabel(t, tr.status)}
                    </span>
                  </div>
                  <div className="trace-list__meta">
                    {formatTime(locale, tr.startedAt)} · {formatMs(t, tr.durationMs)} ·{' '}
                    {t('trace.spanCount', { count: String(tr.spanCount) })} · {tr.kinds.map((kind) => spanKindLabel(t, kind)).join(', ')}
                    {totalTokens(tr) > 0 && <> · {t('trace.tokens', { count: String(totalTokens(tr)) })}</>}
                  </div>
                  <div className="trace-list__ids">
                    {t('trace.bot')} {shortId(tr.botId)} · {t('trace.traceId')} {shortId(tr.traceId)}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {selected && (
        <section className="trace-detail">
          <div className="row trace-detail__toolbar">
            <button
              className="btn secondary"
              onClick={() => {
                pendingListFocusTraceIdRef.current = selected.traceId;
                detailRequestId.current += 1;
                setDetailLoading(false);
                setSelected(null);
              }}
            >
              {t('trace.backToList')}
            </button>
            <button className="btn secondary" onClick={() => void openTrace(selected.traceId)} disabled={detailLoading}>
              {t('trace.refresh')}
            </button>
          </div>
          <h3 className="trace-detail__title">{t('trace.run')} {shortId(selected.runId)}</h3>
          <p className="trace-detail__summary">
            {formatTime(locale, selected.startedAt)} · {t('trace.totalTime', { time: formatMs(t, selected.durationMs) })} ·{' '}
            {t('trace.spanCount', { count: String(selected.spans.length) })}
            {totalTokens(selected) > 0 && <> · {t('trace.tokens', { count: String(totalTokens(selected)) })}</>}
          </p>
          {detailLoading && <p aria-hidden="true">{t('trace.loading')}</p>}
          {selected.spans.length === 0 && !detailLoading && <p className="empty">{t('trace.noSpans')}</p>}
          <ul className="task-list trace-span-list">
            {[...selected.spans]
              .sort((a, b) => a.startedAt - b.startedAt)
              .map((span) => {
                const offset = traceTotal > 0 ? Math.max(0, span.startedAt - traceStart) : 0;
                const widthPct =
                  traceTotal > 0 && span.durationMs !== null
                    ? Math.max(1.5, (span.durationMs / traceTotal) * 100)
                    : 1.5;
                // Defence in depth: sanitize every persisted free-text boundary
                // before it reaches the renderer, even if the core trace was
                // already sanitized before persistence.
                const inputSummary = span.inputSummary ? redactTraceError(span.inputSummary, t('trace.redactedError')) : '';
                const outputSummary = span.outputSummary ? redactTraceError(span.outputSummary, t('trace.redactedError')) : '';
                const errorText = span.error ? redactTraceError(span.error, t('trace.redactedError')) : '';
                const attributesText = span.attributes
                  ? Object.entries(span.attributes)
                    .map(([key, value]) => `${key}=${redactTraceError(String(value), t('trace.redactedError'))}`)
                    .join(' · ')
                  : '';
                return (
                  <li key={span.id} className="trace-span">
                    <div className="row trace-span__header">
                      <span>
                        <span className={`badge trace-kind-badge trace-kind--${span.kind}`}>
                          {spanKindLabel(t, span.kind)}
                        </span>
                        <strong>{span.name}</strong>
                      </span>
                      <span className={`trace-span__status trace-span__status--${span.status}`}>
                        +{formatMs(t, offset)} · {formatMs(t, span.durationMs)} ·{' '}
                        {span.status === 'ok'
                          ? `✓ ${traceStatusLabel(t, span.status)}`
                          : span.status === 'error'
                            ? `✗ ${traceStatusLabel(t, span.status)}`
                            : span.status === 'blocked'
                              ? `⊘ ${traceStatusLabel(t, span.status)}`
                              : traceStatusLabel(t, span.status)}
                      </span>
                    </div>
                    {/* Timeline bar: position + length relative to the whole trace. */}
                    <div
                      className="trace-timeline"
                      role="img"
                      aria-label={t('trace.timelineBarLabel', { name: span.name, offset: formatMs(t, offset), duration: formatMs(t, span.durationMs) })}
                    >
                      <div
                        className={`trace-timeline__bar trace-kind--${span.kind}`}
                        style={{
                          left: `${traceTotal > 0 ? (offset / traceTotal) * 100 : 0}%`,
                          width: `${widthPct}%`,
                        }}
                      />
                    </div>
                    {inputSummary && (
                      <p className="trace-span__summary">
                        <span style={{ color: 'var(--text-dim)' }}>{t('trace.input')}: </span>
                        {inputSummary}
                      </p>
                    )}
                    {outputSummary && (
                      <p className="trace-span__summary">
                        <span>{t('trace.output')}: </span>
                        {outputSummary}
                      </p>
                    )}
                    {errorText && <p className="error trace-span__error">{errorText}</p>}
                    {attributesText && (
                      <p className="trace-span__attributes">{attributesText}</p>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      )}
    </main>
  );
}
