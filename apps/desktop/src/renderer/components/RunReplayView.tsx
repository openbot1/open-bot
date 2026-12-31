/**
 * RunReplayView — replay a run from the event-sourced run log (v1.01, Team T1).
 *
 * Left: run list (newest first, with status + event/tool/file/error
 * counts). Right: the selected run's event timeline — filter by event
 * type, click a row to see its payload, fork from any event, pause /
 * resume a running run, export JSONL, verify the hash chain, and view
 * the replayed state of the run.
 *
 * Data flows through IPC `runlog:*` (the coordinator child reads the
 * store under `<userDataDir>/run-logs/`). Core sanitization is retained,
 * and the renderer applies additional display-only credential redaction
 * before summaries, errors or expanded payloads are shown.
 * IPC goes through the `callOpenBot` helper (the EventLogView pattern):
 * try the channel name first, then the camelCase spelling; when
 * preload is not ready yet it returns null and the UI reports
 * "unavailable" instead of crashing.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type {
  RunLogEventView,
  RunLogMetaView,
  RunLogVerificationView,
  RunReplayStateView,
} from '../types';
import { useT } from '../i18n/useT';
import { redactRunReplayValue } from './runReplayRedaction';
import './RunReplayView.css';

async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

const PAGE_LIMIT = 100;

/** Every event type of the run log (see `packages/core/src/event-log/types.ts`). */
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

type RunEventTypeView = (typeof ALL_TYPES)[number];

type RunReplayTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'approval';

const TYPE_TONES: Record<RunEventTypeView, RunReplayTone> = {
  'run.started': 'neutral',
  'run.prompt': 'accent',
  'model.response': 'accent',
  'tool.call': 'accent',
  'tool.result': 'success',
  'file.change': 'warning',
  'compile.error': 'danger',
  'run.paused': 'warning',
  'run.resumed': 'success',
  'run.forked': 'accent',
  'run.completed': 'success',
  'run.failed': 'danger',
  'run.aborted': 'warning',
  'approval.request': 'approval',
  'approval.decision': 'success',
  'checkpoint.saved': 'neutral',
};

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function safeDisplayString(value: unknown): string {
  return asString(redactRunReplayValue(value));
}

const HIDDEN_RUN_IDENTIFIER_KEYS = new Set([
  'runid',
  'botid',
  'parentrunid',
  'childrunid',
  'otherrunid',
  'sessionid',
]);

/** Keep internal run/agent identifiers out of the expandable user-facing payload. */
function safeDisplayPayload(value: unknown): unknown {
  const redacted = redactRunReplayValue(value);
  if (Array.isArray(redacted)) return redacted.map((entry) => safeDisplayPayload(entry));
  if (typeof redacted !== 'object' || redacted === null) return redacted;
  return Object.fromEntries(
    Object.entries(redacted as Record<string, unknown>)
      .filter(([key]) => !HIDDEN_RUN_IDENTIFIER_KEYS.has(key.toLowerCase()))
      .map(([key, entry]) => [key, safeDisplayPayload(entry)]),
  );
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string');
}

function truncateDisplay(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}…`;
}

type TFn = (key: string, params?: Record<string, string>) => string;

/** Run status label (static t() so the i18n test can scan the key). */
function statusLabel(t: TFn, status: RunLogMetaView['status']): string {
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

/** One-line summary of an event (payload already sanitised). */
function summarizeEvent(t: TFn, event: RunLogEventView): string {
  const p = event.payload;
  switch (event.type) {
    case 'run.started': {
      return asString(p['parentRunId'])
        ? t('runlog.summary.forkedFrom', { seq: String(p['forkFromSeq'] ?? '') })
        : safeDisplayString(p['title']);
    }
    case 'run.prompt':
      return truncateDisplay(safeDisplayString(p['text']), 300);
    case 'model.response': {
      const calls = Array.isArray(p['toolCalls'])
        ? (p['toolCalls'] as Array<Record<string, unknown>>)
            .map((c) => asString(c['tool']))
            .filter((s) => s !== '')
        : [];
      const text = truncateDisplay(safeDisplayString(p['text']), 200);
      return calls.length > 0 ? `${text}${text ? ' · ' : ''}→ ${calls.join(', ')}` : text;
    }
    case 'tool.call': {
      const keys = asStringList(p['argKeys']);
      return keys.length > 0 ? `${asString(p['tool'])}(${keys.join(', ')})` : asString(p['tool']);
    }
    case 'tool.result': {
      const out = truncateDisplay(safeDisplayString(p['outputPreview']), 200);
      return out ? `${asString(p['tool'])} · ${asString(p['status'])} · ${out}` : `${asString(p['tool'])} · ${asString(p['status'])}`;
    }
    case 'file.change':
      return `${asString(p['kind'])} ${asString(p['path'])}`;
    case 'compile.error':
      return truncateDisplay(safeDisplayString(p['firstError']), 300);
    case 'run.paused':
    case 'run.resumed':
      return safeDisplayString(p['reason']);
    case 'run.forked':
      return t('runlog.summary.forked', { seq: String(p['atSeq'] ?? '') });
    case 'run.completed':
      return truncateDisplay(safeDisplayString(p['finalText']), 200);
    case 'run.failed':
    case 'run.aborted':
      return truncateDisplay(safeDisplayString(p['message']), 300);
    case 'approval.request':
      return asString(p['tool']);
    case 'approval.decision':
      return `${asString(p['tool'])} · ${t(p['allowed'] === true ? 'runlog.approval.allow' : 'runlog.approval.deny')}`;
    case 'checkpoint.saved':
      return t('runlog.summary.checkpoint', {
        step: String(p['step'] ?? ''),
        messages: String(p['messages'] ?? ''),
      });
    default:
      return '';
  }
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function statusTone(status: RunLogMetaView['status']): RunReplayTone {
  switch (status) {
    case 'completed':
      return 'success';
    case 'failed':
      return 'danger';
    case 'paused':
    case 'aborted':
      return 'warning';
    case 'running':
      return 'accent';
    default:
      return 'neutral';
  }
}

interface Props {
  onBack: () => void;
}

export default function RunReplayView({ onBack }: Props) {
  const t = useT();
  const payloadRegionBaseId = useId();
  const [runs, setRuns] = useState<RunLogMetaView[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [events, setEvents] = useState<RunLogEventView[]>([]);
  const [total, setTotal] = useState(0);
  const [pageOffset, setPageOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeTypes, setActiveTypes] = useState<ReadonlySet<string>>(() => new Set(ALL_TYPES));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [verification, setVerification] = useState<RunLogVerificationView | null>(null);
  const [verificationLoading, setVerificationLoading] = useState(false);
  const [verificationError, setVerificationError] = useState('');
  const [replay, setReplay] = useState<RunReplayStateView | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState('');
  const [showReplay, setShowReplay] = useState(false);
  const loadGenRef = useRef(0);
  const runsLoadGenRef = useRef(0);
  const selectedRunIdRef = useRef<string | null>(selectedRunId);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    selectedRunIdRef.current = selectedRunId;
  }, [selectedRunId]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Ignore any run-list, event-page, verification, replay or action IPC
      // that resolves after unmount.
      loadGenRef.current += 1;
      runsLoadGenRef.current += 1;
    };
  }, []);

  const loadRuns = useCallback(async () => {
    const gen = ++runsLoadGenRef.current;
    setRunsLoading(true);
    setError('');
    try {
      const list = await callOpenBot<RunLogMetaView[]>('runlog:list', 'listRunLogs');
      if (gen !== runsLoadGenRef.current) return;
      if (list === null) {
        setError(t('runlog.unavailable'));
        return;
      }
      setRuns(list);
      if (selectedRunId === null && list.length > 0) setSelectedRunId(list[0]!.runId);
    } catch (e) {
      if (gen !== runsLoadGenRef.current) return;
      setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));
    } finally {
      if (gen === runsLoadGenRef.current) setRunsLoading(false);
    }
  }, [selectedRunId, t]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const loadPage = useCallback(
    async (runId: string, offset: number, append: boolean) => {
      const gen = loadGenRef.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setEvents([]);
        setTotal(0);
        setVerification(null);
        setReplay(null);
        setShowReplay(false);
      }
      setError('');
      try {
        const types = activeTypes.size === ALL_TYPES.length ? undefined : [...activeTypes];
        const page = await callOpenBot<{ events: RunLogEventView[]; total: number; corruptLines: number }>(
          'runlog:read',
          'getRunLog',
          { runId, ...(types !== undefined ? { query: { types, limit: PAGE_LIMIT, offset } } : { query: { limit: PAGE_LIMIT, offset } }) },
        );
        if (gen !== loadGenRef.current) return;
        if (page === null) {
          setError(t('runlog.unavailable'));
          if (!append) setEvents([]);
          return;
        }
        if (append) setEvents((prev) => [...prev, ...page.events]);
        else setEvents(page.events);
        setTotal(page.total);
        setPageOffset(offset + page.events.length);
        if (page.corruptLines > 0) {
          setError(t('runlog.corruptLines', { count: String(page.corruptLines) }));
        }
      } catch (e) {
        if (gen !== loadGenRef.current) return;
        setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));
        if (!append) setEvents([]);
      } finally {
        if (gen === loadGenRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [activeTypes, t],
  );

  // Verification and replay share the selected-event generation, but keep
  // independent progress/error states so one failed detail read does not hide
  // the other result or leave an empty panel that looks like "no data".
  const loadRunDetails = useCallback((runId: string, gen: number): void => {
    setVerification(null);
    setVerificationLoading(true);
    setVerificationError('');
    setReplay(null);
    setReplayLoading(true);
    setReplayError('');

    void callOpenBot<RunLogVerificationView | null>('runlog:verify', 'verifyRunLog', { runId })
      .then((value) => {
        if (gen !== loadGenRef.current) return;
        if (value === null) {
          setVerificationError(t('runlog.unavailable'));
          return;
        }
        setVerification(value);
      })
      .catch((err: unknown) => {
        if (gen !== loadGenRef.current) return;
        setVerificationError(
          String(redactRunReplayValue(err instanceof Error ? err.message : t('runlog.loadError'))),
        );
      })
      .finally(() => {
        if (gen === loadGenRef.current) setVerificationLoading(false);
      });

    void callOpenBot<RunReplayStateView | null>('runlog:replay', 'replayRunLog', { runId })
      .then((value) => {
        if (gen !== loadGenRef.current) return;
        if (value === null) {
          setReplayError(t('runlog.unavailable'));
          return;
        }
        setReplay(value);
      })
      .catch((err: unknown) => {
        if (gen !== loadGenRef.current) return;
        setReplayError(
          String(redactRunReplayValue(err instanceof Error ? err.message : t('runlog.loadError'))),
        );
      })
      .finally(() => {
        if (gen === loadGenRef.current) setReplayLoading(false);
      });
  }, [t]);

  // Invalidate page, verification and replay reads during commit, before the
  // next passive effect can start requests for the newly rendered selection.
  useLayoutEffect(() => () => {
    loadGenRef.current += 1;
  }, [selectedRunId, loadPage, loadRunDetails]);

  // A selected-run change must also invalidate a pending run-list callback
  // before its replacement passive effect runs.
  useLayoutEffect(() => () => {
    runsLoadGenRef.current += 1;
  }, [selectedRunId, t]);

  // Load events + verify + replay when the run or filter changes.
  useEffect(() => {
    if (!selectedRunId) return;
    loadGenRef.current += 1;
    const gen = loadGenRef.current;
    setPageOffset(0);
    setExpanded(new Set());
    void loadPage(selectedRunId, 0, false);
    loadRunDetails(selectedRunId, gen);
  }, [selectedRunId, loadPage, loadRunDetails]);

  const selectedRun = runs.find((r) => r.runId === selectedRunId) ?? null;

  const refreshAll = useCallback(() => {
    setNotice('');
    void loadRuns();
    if (selectedRunId) {
      loadGenRef.current += 1;
      const gen = loadGenRef.current;
      void loadPage(selectedRunId, 0, false);
      loadRunDetails(selectedRunId, gen);
    }
  }, [loadRuns, loadPage, loadRunDetails, selectedRunId]);

  const doPauseResume = useCallback(
    async (action: 'pause' | 'resume') => {
      const operationRunId = selectedRunId;
      if (!operationRunId) return;
      const isCurrentRun = () =>
        mountedRef.current && selectedRunIdRef.current === operationRunId;
      setNotice('');
      setError('');
      try {
        const res = await callOpenBot<{ runId: string; changed: boolean; seq: number }>(
          `runlog:${action}`,
          action === 'pause' ? 'pauseRunLog' : 'resumeRunLog',
          { runId: operationRunId },
        );
        if (!isCurrentRun()) return;
        if (res === null) {
          setError(t('runlog.unavailable'));
          return;
        }
        setNotice(
          action === 'pause'
            ? t('runlog.pausedNotice', { seq: String(res.seq) })
            : t('runlog.resumedNotice', { seq: String(res.seq) }),
        );
        if (isCurrentRun()) refreshAll();
      } catch (e) {
        if (isCurrentRun()) {
          setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));
        }
      }
    },
    [selectedRunId, refreshAll, t],
  );

  const doFork = useCallback(
    async (fromSeq?: number) => {
      const operationRunId = selectedRunId;
      if (!operationRunId) return;
      const isCurrentRun = () =>
        mountedRef.current && selectedRunIdRef.current === operationRunId;
      setNotice('');
      setError('');
      try {
        const res = await callOpenBot<{ childRunId: string; copiedEvents: number }>(
          'runlog:fork',
          'forkRunLog',
          { runId: operationRunId, ...(fromSeq !== undefined ? { fromSeq } : {}) },
        );
        if (!isCurrentRun()) return;
        if (res === null) {
          setError(t('runlog.unavailable'));
          return;
        }
        setNotice(t('runlog.forkedNotice', { count: String(res.copiedEvents) }));
        setSelectedRunId(res.childRunId);
        void loadRuns();
      } catch (e) {
        if (isCurrentRun()) {
          setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));
        }
      }
    },
    [selectedRunId, loadRuns, t],
  );

  const doExport = useCallback(async () => {
    const operationRunId = selectedRunId;
    if (!operationRunId) return;
    const isCurrentRun = () =>
      mountedRef.current && selectedRunIdRef.current === operationRunId;
    setNotice('');
    setError('');
    try {
      const res = await callOpenBot<{ runId: string; jsonl: string }>('runlog:export', 'exportRunLog', {
        runId: operationRunId,
      });
      if (!isCurrentRun()) return;
      if (res === null) {
        setError(t('runlog.unavailable'));
        return;
      }
      const blob = new Blob([res.jsonl], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${operationRunId}.jsonl`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(t('runlog.exportedNotice'));
    } catch (e) {
      if (isCurrentRun()) {
        setError(String(redactRunReplayValue(e instanceof Error ? e.message : t('runlog.loadError'))));
      }
    }
  }, [selectedRunId, t]);

  const toggleType = (type: string): void => {
    setActiveTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const toggleExpanded = (key: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const eventStatusAnnouncement = error
    ? ''
    : runsLoading || loading || loadingMore || verificationLoading || replayLoading
      ? t('runlog.loading')
      : [
          notice,
          selectedRun
            ? events.length === 0
              ? t('runlog.empty')
              : t('runlog.count', { count: String(events.length), total: String(total) })
            : runs.length === 0
              ? t('runlog.noRuns')
              : '',
          verification === null
            ? ''
            : verification.ok
              ? t('runlog.verifyOk', { count: String(verification.eventCount) })
              : t('runlog.verifyBad', { seq: String(verification.firstBadSeq ?? 0) }),
        ].filter(Boolean).join('. ');

  return (
    <div
      className="panel run-replay-workspace"
      data-testid="run-replay-workspace"
    >
      <p className="run-replay-announcement" role="status" aria-live="polite" aria-atomic="true">{eventStatusAnnouncement}</p>
      <header className="run-replay-header">
        <button className="btn secondary run-replay-back" onClick={onBack}>{t('runlog.back')}</button>
        <div className="run-replay-heading">
          <h2 className="run-replay-title" id="run-replay-title">{t('runlog.title')}</h2>
          <p className="run-replay-intro">{t('runlog.intro')}</p>
          <p className="run-replay-scope" data-testid="run-replay-scope">{t('runlog.scope.allAgents')}</p>
        </div>
      </header>

      <div className="run-replay-toolbar">
        <button className="btn secondary" onClick={refreshAll} disabled={runsLoading}>
          {t('runlog.refresh')}
        </button>
        {verificationLoading && (
          <span className="run-replay-verification" data-testid="runlog-verify-loading">
            {t('runlog.loading')}
          </span>
        )}
        {verificationError && (
          <span className="run-replay-verification run-replay-verification--error" role="alert" data-testid="runlog-verification-error">
            {verificationError}
          </span>
        )}
        {verification !== null && (
          <span
            className="run-replay-verification"
            data-valid={verification.ok}
            data-testid="runlog-verify"
          >
            {verification.ok
              ? t('runlog.verifyOk', { count: String(verification.eventCount) })
              : t('runlog.verifyBad', { seq: String(verification.firstBadSeq ?? 0) })}
          </span>
        )}
      </div>
      {error && <p className="error run-replay-error" role="alert" aria-live="assertive">{error}</p>}
      {notice && <p className="run-replay-notice" aria-hidden="true">{notice}</p>}

      <div className="run-replay-layout">
        <aside className="run-replay-sidebar" aria-label={t('runlog.runs')} aria-busy={runsLoading}>
          <h3 className="run-replay-section-title">{t('runlog.runs')}</h3>
          {runsLoading && <p className="run-replay-loading" aria-hidden="true">{t('runlog.loading')}</p>}
          {!runsLoading && runs.length === 0 && !error && <p className="empty run-replay-empty">{t('runlog.noRuns')}</p>}
          <ul className="task-list run-replay-run-list">
            {runs.map((run) => (
              <li key={run.runId} className="run-replay-run-item">
                <button
                  type="button"
                  className="run-replay-run-choice"
                  aria-pressed={run.runId === selectedRunId}
                  onClick={() => setSelectedRunId(run.runId)}
                >
                  <span className="run-replay-run-heading">
                    <strong className="run-replay-run-name">
                      {safeDisplayString(run.title) || t('runlog.untitledRun')}
                    </strong>
                    <span className={`run-replay-status run-replay-status--${statusTone(run.status)}`}>
                      {statusLabel(t, run.status)}
                    </span>
                  </span>
                  <span className="run-replay-run-meta">
                    {formatTime(run.startedAt)}
                  </span>
                  <span className="run-replay-run-stats">
                    {t('runlog.runStats', {
                      events: String(run.eventCount),
                      tools: String(run.toolCalls),
                      files: String(run.fileChanges),
                      errors: String(run.errors),
                    })}
                  </span>
                  {run.parentRunId && (
                    <span className="run-replay-run-parent">
                      {t('runlog.forkedRun')}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="run-replay-detail" aria-label={t('runlog.title')}>
          {selectedRun && (
            <>
              <div className="run-replay-detail-toolbar">
                <button
                  className="btn secondary"
                  onClick={() => void doPauseResume('pause')}
                  disabled={selectedRun.status !== 'running'}
                >
                  {t('runlog.pause')}
                </button>
                <button
                  className="btn secondary"
                  onClick={() => void doPauseResume('resume')}
                  disabled={selectedRun.status !== 'paused'}
                >
                  {t('runlog.resume')}
                </button>
                <button className="btn secondary" onClick={() => void doFork()}>
                  {t('runlog.fork')}
                </button>
                <button className="btn secondary" onClick={() => void doExport()}>
                  {t('runlog.export')}
                </button>
                <button
                  className="btn secondary"
                  onClick={() => setShowReplay((v) => !v)}
                  aria-expanded={showReplay}
                  aria-controls="run-replay-summary"
                >
                  {t('runlog.showReplay')}
                </button>
                {!showReplay && replayLoading && (
                  <span className="run-replay-verification" data-testid="runlog-replay-loading-collapsed">
                    {t('runlog.loading')}
                  </span>
                )}
                {!showReplay && replayError && (
                  <span className="run-replay-verification run-replay-verification--error" role="alert" data-testid="runlog-replay-error-collapsed">
                    {replayError}
                  </span>
                )}
              </div>

              <div className="run-replay-filter-section">
                <p className="run-replay-filter-label">{t('runlog.filterTypes')}</p>
                <div className="run-replay-filter-group" role="group" aria-label={t('runlog.filterTypes')}>
                  {ALL_TYPES.map((type) => {
                    const active = activeTypes.has(type);
                    return (
                      <button
                        key={type}
                        type="button"
                        className={`btn secondary run-replay-filter run-replay-filter--${TYPE_TONES[type]}`}
                        aria-pressed={active}
                        onClick={() => toggleType(type)}
                      >
                        {type}
                      </button>
                    );
                  })}
                </div>
              </div>

              <section
                className="run-replay-summary"
                id="run-replay-summary"
                aria-labelledby="run-replay-summary-title"
                aria-busy={replayLoading}
                data-testid="run-replay-summary"
                hidden={!showReplay}
              >
                  <h3 className="run-replay-section-title" id="run-replay-summary-title">{t('runlog.replayTitle')}</h3>
                  {replayLoading && (
                    <p className="run-replay-loading" aria-hidden="true" data-testid="runlog-replay-loading">
                      {t('runlog.loading')}
                    </p>
                  )}
                  {replayError && (
                    <p className="error run-replay-error" role="alert" data-testid="runlog-replay-error">
                      {replayError}
                    </p>
                  )}
                  {replay && (
                    <>
                      <p className="run-replay-summary-prompt">
                        {t('runlog.replayPrompt', { prompt: safeDisplayString(replay.prompt) || '—' })}
                      </p>
                      <p className="run-replay-summary-stats">
                        {t('runlog.replayStats', {
                          steps: String(replay.steps),
                          tools: String(replay.toolCalls.length),
                          tokens: String(replay.tokensUsed),
                          errors: String(replay.errors.length),
                        })}
                      </p>
                      <p className="run-replay-summary-digest">
                        {t('runlog.replayDigest', { digest: replay.digest.slice(0, 16) })}
                      </p>
                      {replay.errors.length > 0 && (
                        <ul className="run-replay-summary-errors">
                          {replay.errors.map((e, i) => (
                            <li key={i}>{safeDisplayString(e)}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
              </section>

              {loading && <p className="run-replay-loading" aria-hidden="true">{t('runlog.loading')}</p>}
              {!loading && events.length === 0 && !error && <p className="empty run-replay-empty">{t('runlog.empty')}</p>}
              {events.length > 0 && (
                <section className="run-replay-timeline" aria-label={t('runlog.title')} aria-busy={loading || loadingMore}>
                  <div className="run-replay-timeline-header">
                    <span className="run-replay-event-count">
                      {t('runlog.count', { count: String(events.length), total: String(total) })}
                    </span>
                  </div>
                  <div className="run-replay-event-scroll">
                    <ol className="run-replay-event-list" id="run-replay-event-list">
                      {events.map((event) => {
                        const key = `${event.runId}:${event.seq}`;
                        const isOpen = expanded.has(key);
                        const payloadId = `${payloadRegionBaseId}-event-${event.seq}`;
                        return (
                          <li key={key} className="run-replay-event">
                            <div className="run-replay-event-header">
                              <div className="run-replay-event-summary">
                                <span className={`badge run-replay-event-badge run-replay-event-badge--${TYPE_TONES[event.type as RunEventTypeView] ?? 'neutral'}`}>
                                  {event.type}
                                </span>
                                <strong>#{event.seq}</strong>
                                <span className="run-replay-event-description">{summarizeEvent(t, event)}</span>
                              </div>
                              <time className="run-replay-event-time" dateTime={event.at}>
                                {formatTime(event.at)}
                              </time>
                            </div>
                            <div className="run-replay-event-actions">
                              <button
                                type="button"
                                className="btn secondary"
                                aria-expanded={isOpen}
                                aria-label={`${isOpen ? t('runlog.hidePayload') : t('runlog.showPayload')} — ${event.type} #${event.seq}`}
                                aria-controls={payloadId}
                                onClick={() => toggleExpanded(key)}
                              >
                                {isOpen ? t('runlog.hidePayload') : t('runlog.showPayload')}
                              </button>
                              <button
                                type="button"
                                className="btn secondary"
                                onClick={() => void doFork(event.seq)}
                                title={t('runlog.forkFromHereTitle')}
                              >
                                {t('runlog.forkFromHere')}
                              </button>
                            </div>
                            <div
                              id={payloadId}
                              hidden={!isOpen}
                              style={{ display: isOpen ? 'block' : 'none' }}
                            >
                              {isOpen ? (
                                <pre className="run-replay-event-payload">
                                  {JSON.stringify(safeDisplayPayload(event.payload), null, 2)}
                                </pre>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                  {pageOffset < total && (
                    <div className="run-replay-load-more">
                      <button
                        className="btn secondary"
                        aria-controls="run-replay-event-list"
                        onClick={() => void loadPage(selectedRun.runId, pageOffset, true)}
                        disabled={loadingMore}
                      >
                        {t('runlog.loadMore')}
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
          {!selectedRun && !runsLoading && runs.length > 0 && (
            <p className="empty run-replay-empty">{t('runlog.selectRun')}</p>
          )}
        </section>
      </div>
    </div>
  );
}
