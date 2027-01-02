import { useCallback, useEffect, useRef, useState } from 'react';
import type { McpTaskStatusView, McpTaskViewLike } from '../types';
import { useT } from '../i18n/useT';
import { redactToolEventValue } from './toolEventRedaction';

interface Props {
  onBack: () => void;
}

/** Static status -> i18n key map (kept literal so the i18n key scan finds every key). */
const STATUS_KEYS: Record<McpTaskStatusView, string> = {
  working: 'mcpTasks.status.working',
  input_required: 'mcpTasks.status.input_required',
  completed: 'mcpTasks.status.completed',
  failed: 'mcpTasks.status.failed',
  cancelled: 'mcpTasks.status.cancelled',
};

const ORIGIN_KEYS: Record<NonNullable<McpTaskViewLike['origin']>, string> = {
  client: 'mcpTasks.origin.client',
  'server-directed': 'mcpTasks.origin.serverDirected',
};

function progressValue(task: McpTaskViewLike): number | null {
  if (task.progress === undefined || !Number.isFinite(task.progress)) return null;
  return Math.round(Math.max(0, Math.min(1, task.progress)) * 100);
}

function formatProgress(task: McpTaskViewLike): string | null {
  const value = progressValue(task);
  return value === null ? null : `${value}%`;
}

function isActive(task: McpTaskViewLike): boolean {
  return task.status === 'working' || task.status === 'input_required';
}

function formatElapsed(task: McpTaskViewLike, now: number): string {
  const ms = Math.max(0, now - task.createdAt);
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatResult(result: unknown): string {
  if (result === undefined) return '';
  const safeResult = redactToolEventValue(result);
  const text = typeof safeResult === 'string' ? safeResult : JSON.stringify(safeResult, null, 2);
  return text.length > 2000 ? `${text.slice(0, 2000)}\n[…]` : text;
}

/**
 * MCP Tasks view (v0.98, wave T6): list long-running MCP tasks across
 * all bot workspaces, with live status, timeout info, and cancel.
 * Refreshes on the `mcp-tasks:changed` push from main and polls every
 * 5s while any task is still active.
 */
export default function McpTasksView({ onBack }: Props) {
  const t = useT();
  const [tasks, setTasks] = useState<McpTaskViewLike[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Keep the live-region node mounted before its message is populated.
  const [statusMessage, setStatusMessage] = useState('');
  const mountedRef = useRef(false);
  const refreshRequestRef = useRef(0);
  const cancelInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      refreshRequestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setStatusMessage(
      loading ? t('mcpTasks.loading') : tasks.length === 0 ? t('mcpTasks.empty') : '',
    );
  }, [loading, tasks.length, t]);

  const refresh = useCallback(async () => {
    const requestId = ++refreshRequestRef.current;
    const isCurrent = () => mountedRef.current && refreshRequestRef.current === requestId;

    if (typeof window.openBot.listMcpTasks !== 'function') {
      if (isCurrent()) setLoading(false);
      return;
    }
    try {
      const next = await window.openBot.listMcpTasks();
      if (!isCurrent()) return;
      if (!Array.isArray(next)) throw new Error('MCP task list is not an array');
      setTasks(next);
      setError('');
    } catch (err) {
      if (!isCurrent()) return;
      setError(t('mcpTasks.cancelFailed', { message: String(redactToolEventValue((err as Error).message)) }));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (typeof window.openBot.onMcpTasksChanged !== 'function') return undefined;
    return window.openBot.onMcpTasksChanged((next) => {
      if (!mountedRef.current) return;
      // A pushed snapshot is newer than any list read already in flight.
      refreshRequestRef.current += 1;
      setTasks(next);
      setError('');
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (!tasks.some(isActive)) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [tasks, refresh]);

  const cancelTask = async (task: McpTaskViewLike) => {
    // Serialize cancellation globally: one operation owns the busy state
    // until it settles, so concurrent row actions cannot hide one another.
    if (cancelInFlightRef.current || typeof window.openBot.cancelMcpTask !== 'function') return;
    cancelInFlightRef.current = true;
    setBusyKey(task.key);
    setError('');
    try {
      await window.openBot.cancelMcpTask(task.workspaceDir, task.key);
      if (mountedRef.current) await refresh();
    } catch (err) {
      if (mountedRef.current) {
        setError(t('mcpTasks.cancelFailed', { message: String(redactToolEventValue((err as Error).message)) }));
      }
    } finally {
      cancelInFlightRef.current = false;
      if (mountedRef.current) setBusyKey(null);
    }
  };

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>{t('mcpTasks.title')}</h2>
        <button className="btn secondary" onClick={onBack}>{t('mcp.back')}</button>
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <button className="btn secondary" data-testid="mcp-tasks-refresh" onClick={() => void refresh()} disabled={loading}>
          {loading ? t('mcpTasks.loading') : t('mcpTasks.refresh')}
        </button>
        <span style={{ color: 'var(--text-dim)' }}>{t('mcpTasks.count', { count: String(tasks.length) })}</span>
      </div>
      {error !== '' && (
        <p className="error" role="alert" aria-live="assertive" aria-atomic="true" data-testid="mcp-tasks-error">
          {error}
        </p>
      )}
      <p
        className={statusMessage !== '' ? 'empty' : undefined}
        style={statusMessage === '' ? { margin: 0 } : undefined}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="mcp-tasks-status"
      >
        {statusMessage}
      </p>
      {!loading && tasks.length > 0 && (
        <ul className="task-list">
          {tasks.map((task) => (
            <li key={`${task.workspaceDir}:${task.key}`}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>{task.label}</strong>
                <span className={`badge ${task.status}`}>{t(STATUS_KEYS[task.status])}</span>
              </div>
              <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>
                {t('mcpTasks.server', { name: task.serverName })} ·{' '}
                {t('mcpTasks.method', { name: task.method })} ·{' '}
                {t('mcpTasks.elapsed', { time: formatElapsed(task, now) })} ·{' '}
                {t('mcpTasks.pollInterval', { ms: String(task.pollIntervalMs) })}
                {task.origin !== undefined ? ` · ${t(ORIGIN_KEYS[task.origin])}` : ''}
              </p>
              {progressValue(task) !== null && (
                <div style={{ marginTop: 8 }}>
                  <div
                    role="progressbar"
                    aria-label={task.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progressValue(task) ?? 0}
                    aria-valuetext={`${t('mcpTasks.progress', { percent: `${progressValue(task) ?? 0}%` })}${task.progressMessage ? ` — ${task.progressMessage}` : ''}`}
                    data-testid={`mcp-task-progress-${task.key}`}
                    style={{
                      height: 8,
                      borderRadius: 4,
                      background: 'var(--surface-muted)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      aria-hidden="true"
                      style={{
                        height: '100%',
                        width: `${progressValue(task) ?? 0}%`,
                        background: 'var(--accent, #4a90d9)',
                      }}
                    />
                  </div>
                  <p style={{ margin: '4px 0 0', color: 'var(--text-dim)' }}>
                    {t('mcpTasks.progress', { percent: formatProgress(task) as string })}
                    {task.progressMessage ? ` — ${task.progressMessage}` : ''}
                  </p>
                </div>
              )}
              {task.status === 'input_required' && (
                <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>
                  {t('mcpTasks.inputRequiredHint')}
                </p>
              )}
              <p style={{ margin: '4px 0 0', color: 'var(--text-dim)' }}>
                {task.timeoutMs !== undefined
                  ? t('mcpTasks.timeout', { seconds: String(Math.round(task.timeoutMs / 1000)) })
                  : t('mcpTasks.noTimeout')}
                {task.timedOut ? ` · ${t('mcpTasks.timedOut')}` : ''}
              </p>
              {task.error !== undefined && task.error !== '' && (
                <p style={{ margin: '6px 0 0', color: 'var(--text-dim)' }}>
                  {t('mcpTasks.error', { message: String(redactToolEventValue(task.error)) })}
                </p>
              )}
              {task.status === 'completed' && task.result !== undefined && (
                <pre
                  style={{
                    margin: '6px 0 0',
                    padding: 8,
                    background: 'var(--surface-muted)',
                    borderRadius: 6,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {formatResult(task.result)}
                </pre>
              )}
              {isActive(task) && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button
                    className="btn secondary"
                    data-testid={`mcp-task-cancel-${task.key}`}
                    onClick={() => void cancelTask(task)}
                    disabled={busyKey !== null}
                  >
                    {t('mcpTasks.cancel')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
