import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AcpControlAgentView,
  AcpControlBudgetView,
  AcpControlDiscoveredView,
  AcpControlReportView,
  AcpControlSnapshot,
  AcpControlTurnView,
} from '../types';
import { useLocale, useT } from '../i18n/useT';
import { redactAcpControlError, safeAcpControlError } from './acpControlErrorRedaction';
import './AcpControlCenterView.css';

/**
 * ACP Control Center view (v1.12, Team T4) — managed external CLI
 * agents (Claude Code, Codex, Gemini CLI, OpenCode, ...).
 *
 * Data flows over IPC `acp-control:*` (main.ts -> AcpControlCenter
 * in the main process, state under <userData>/acp-control). Outside
 * desktop (no IPC) it receives `snapshot` via props — the component
 * never guesses numbers and never shows fake agents.
 *
 * Nothing here spawns a process directly: Start/Stop/Register go
 * through the main-process center, which spawns the CLI binary with
 * that CLI's own login. Budgets are enforced by the center before
 * every turn; this view only displays the evaluation it returns.
 */

/** Call a window.openBot method by IPC channel, falling back to camelCase. */
async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

function formatCost(locale: string, costUsd: number | null): string {
  if (costUsd === null) return '—';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(costUsd);
  } catch {
    return costUsd.toFixed(4).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
  }
}

function formatDateTime(locale: string, value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  } catch {
    return date.toLocaleString(locale);
  }
}

function formatReportDate(locale: string, value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (!Number.isFinite(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
  } catch {
    return date.toLocaleDateString(locale);
  }
}

function formatWallMs(t: (key: string, params?: Record<string, string>) => string, ms: number): string {
  if (ms < 1000) return t('acpControl.duration.milliseconds', { value: String(Math.round(ms)) });
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return t('acpControl.duration.seconds', { value: String(totalSeconds) });
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return [
      t('acpControl.duration.minutes', { value: String(minutes) }),
      ...(seconds > 0 ? [t('acpControl.duration.seconds', { value: String(seconds) })] : []),
    ].join(' ');
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return [
    t('acpControl.duration.hours', { value: String(hours) }),
    ...(remainingMinutes > 0 ? [t('acpControl.duration.minutes', { value: String(remainingMinutes) })] : []),
  ].join(' ');
}

function localizeWallTimeReason(
  t: (key: string, params?: Record<string, string>) => string,
  value: string,
): string {
  return value.replace(/(\d+)(ms|s|m|h)\b/g, (_match, amount: string, unit: string) => {
    const key = unit === 'ms'
      ? 'acpControl.duration.milliseconds'
      : unit === 's'
        ? 'acpControl.duration.seconds'
        : unit === 'm'
          ? 'acpControl.duration.minutes'
          : 'acpControl.duration.hours';
    return t(key, { value: amount });
  });
}
function alertKindLabel(t: (key: string) => string, kind: string): string {
  if (kind === 'exceeded') return t('acpControl.alertExceeded');
  if (kind === 'blocked') return t('acpControl.alertBlocked');
  return t('acpControl.alertWarned');
}
function statusLabel(t: (key: string) => string, status: string): string {
  if (status === 'starting') return t('acpControl.statusStarting');
  if (status === 'running') return t('acpControl.statusRunning');
  if (status === 'stopped') return t('acpControl.statusStopped');
  if (status === 'error') return t('acpControl.statusError');
  if (status === 'blocked') return t('acpControl.statusBlocked');
  if (status === 'registered') return t('acpControl.statusRegistered');
  return t('acpControl.statusUnknown');
}

function turnStatusLabel(t: (key: string) => string, status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === 'running') return t('acpControl.statusRunning');
  if (normalized === 'starting' || normalized === 'pending') return t('acpControl.statusStarting');
  if (normalized === 'completed' || normalized === 'complete' || normalized === 'success' || normalized === 'ok') return t('acpControl.statusCompleted');
  if (normalized === 'stopped' || normalized === 'aborted' || normalized === 'cancelled' || normalized === 'canceled') return t('acpControl.statusStopped');
  if (normalized === 'blocked') return t('acpControl.statusBlocked');
  if (normalized === 'error' || normalized === 'failed') return t('acpControl.statusError');
  return t('acpControl.statusUnknown');
}

function stopReasonLabel(t: (key: string) => string, reason: string): string {
  const normalized = reason.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!normalized || ['complete', 'completed', 'normal', 'success', 'finished', 'end turn'].includes(normalized)) return t('acpControl.stopReasonNormal');
  if (normalized.includes('timeout') || normalized === 'timed out') return t('acpControl.stopReasonTimeout');
  if (['cancelled', 'canceled', 'aborted', 'stopped'].includes(normalized)) return t('acpControl.stopReasonCancelled');
  if (['blocked', 'approval required', 'budget blocked'].includes(normalized)) return t('acpControl.stopReasonBlocked');
  if (['error', 'failed', 'failure'].includes(normalized)) return t('acpControl.stopReasonError');
  return t('acpControl.stopReasonOther');
}

function dimensionLabel(t: (key: string) => string, dimension: string): string {
  if (dimension === 'tokens') return t('acpControl.dimensionTokens');
  if (dimension === 'cost') return t('acpControl.dimensionCost');
  if (dimension === 'calls') return t('acpControl.dimensionCalls');
  return t('acpControl.dimensionWallTime');
}

function budgetReasonLabel(t: (key: string, params?: Record<string, string>) => string, reason: string): string {
  const exceeded = /^(.+?) exceeded: (.+) of (.+)$/.exec(reason);
  if (exceeded) {
    const dimension = exceeded[1] === 'cost (USD)' ? 'cost' : exceeded[1] === 'wall time' ? 'wallMs' : exceeded[1];
    return t('acpControl.reasonExceeded', {
      dimension: dimensionLabel(t, dimension),
      used: dimension === 'wallMs' ? localizeWallTimeReason(t, exceeded[2]) : exceeded[2],
      limit: dimension === 'wallMs' ? localizeWallTimeReason(t, exceeded[3]) : exceeded[3],
    });
  }
  const warned = /^(.+?) at (\d+%) of (.+)$/.exec(reason);
  if (warned) {
    const dimension = warned[1] === 'cost (USD)' ? 'cost' : warned[1] === 'wall time' ? 'wallMs' : warned[1];
    return t('acpControl.reasonWarned', {
      dimension: dimensionLabel(t, dimension),
      fraction: warned[2],
      limit: dimension === 'wallMs' ? localizeWallTimeReason(t, warned[3]) : warned[3],
    });
  }
  return t('acpControl.reasonUnknown');
}

function budgetCapText(t: (key: string, params?: Record<string, string>) => string, budget: AcpControlBudgetView): string {
  const parts: string[] = [];
  if (budget.maxTokensPerDay !== undefined) parts.push(t('acpControl.tokensPerDayShort', { value: String(budget.maxTokensPerDay) }));
  if (budget.maxCostUsdPerDay !== undefined) parts.push(t('acpControl.costPerDayShort', { value: String(budget.maxCostUsdPerDay) }));
  if (budget.maxCallsPerDay !== undefined) parts.push(t('acpControl.callsPerDayShort', { value: String(budget.maxCallsPerDay) }));
  if (budget.maxWallMsPerDay !== undefined) parts.push(t('acpControl.wallPerDayShort', { value: formatWallMs(t, budget.maxWallMsPerDay) }));
  return parts.join(' · ');
}

function percentBar(fraction: number | null): { width: string; tone: 'neutral' | 'warning' | 'danger' } {
  if (fraction === null) return { width: '0%', tone: 'neutral' };
  const pct = Math.min(100, Math.max(0, Math.round(fraction * 100)));
  return {
    width: `${pct}%`,
    tone: fraction >= 1 ? 'danger' : fraction >= 0.8 ? 'warning' : 'neutral',
  };
}

export default function AcpControlCenterView({
  snapshot: snapshotProp,
  onBack,
}: {
  snapshot?: AcpControlSnapshot | null;
  onBack: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [snapshot, setSnapshot] = useState<AcpControlSnapshot | null>(snapshotProp ?? null);
  const [discovered, setDiscovered] = useState<AcpControlDiscoveredView[]>([]);
  const [loading, setLoading] = useState(snapshotProp === undefined);
  const [discovering, setDiscovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [budgetEditor, setBudgetEditor] = useState<string | null>(null);
  const [budgetForm, setBudgetForm] = useState({ maxTokensPerDay: '', maxCostUsdPerDay: '', maxCallsPerDay: '', maxWallMsPerDay: '' });
  const [history, setHistory] = useState<Record<string, AcpControlTurnView[]>>({});
  const [reports, setReports] = useState<Record<string, AcpControlReportView>>({});
  const mountedRef = useRef(false);
  const snapshotLoadGeneration = useRef(0);
  const discoveryGeneration = useRef(0);
  const historyGeneration = useRef<Record<string, number>>({});
  const reportGeneration = useRef<Record<string, number>>({});
  const actionInFlight = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      snapshotLoadGeneration.current += 1;
      discoveryGeneration.current += 1;
      actionInFlight.current = false;
      for (const agentId of Object.keys(historyGeneration.current)) historyGeneration.current[agentId] += 1;
      for (const agentId of Object.keys(reportGeneration.current)) reportGeneration.current[agentId] += 1;
    };
  }, []);

  const load = useCallback(async () => {
    if (!mountedRef.current) return;
    const requestId = ++snapshotLoadGeneration.current;
    setLoading(true);
    setError(null);
    try {
      const data = await callOpenBot<AcpControlSnapshot>('acp-control:list', 'getAcpControlSnapshot');
      if (!mountedRef.current || requestId !== snapshotLoadGeneration.current) return;
      if (data) setSnapshot(data);
      else setError(t('acpControl.loadError'));
    } catch (err) {
      if (!mountedRef.current || requestId !== snapshotLoadGeneration.current) return;
      setError(safeAcpControlError(err, t('acpControl.loadError'), t('acpControl.redactedError')));
    } finally {
      if (mountedRef.current && requestId === snapshotLoadGeneration.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (snapshotProp !== undefined) {
      // In embedded/preview hosts the prop is the authoritative snapshot.
      // Invalidate any older IPC request before publishing the new value.
      snapshotLoadGeneration.current += 1;
      setSnapshot(snapshotProp);
      setLoading(false);
      setError(null);
      return;
    }
    void load();
  }, [snapshotProp, load]);

  const beginAction = useCallback((agentId: string): boolean => {
    if (!mountedRef.current || actionInFlight.current) return false;
    actionInFlight.current = true;
    setBusy(agentId);
    return true;
  }, []);

  const finishAction = useCallback(() => {
    actionInFlight.current = false;
    if (mountedRef.current) setBusy(null);
  }, []);

  const discover = useCallback(async () => {
    if (!mountedRef.current) return;
    const requestId = ++discoveryGeneration.current;
    setDiscovering(true);
    setError(null);
    try {
      const found = await callOpenBot<AcpControlDiscoveredView[]>('acp-control:discover', 'discoverAcpControlAgents', { probeAcp: false });
      if (!mountedRef.current || requestId !== discoveryGeneration.current) return;
      if (found) setDiscovered(found);
      else setError(t('acpControl.loadError'));
    } catch (err) {
      if (!mountedRef.current || requestId !== discoveryGeneration.current) return;
      setError(safeAcpControlError(err, t('acpControl.loadError'), t('acpControl.redactedError')));
    } finally {
      if (mountedRef.current && requestId === discoveryGeneration.current) setDiscovering(false);
    }
  }, [t]);

  const runAction = useCallback(
    async (agentId: string, channel: string, camel: string, ...args: unknown[]) => {
      if (!beginAction(agentId)) return;
      setError(null);
      try {
        const actionResult = await callOpenBot(channel, camel, ...args);
        if (actionResult === null) throw new Error(t('acpControl.actionError'));
        if (!mountedRef.current) return;
        await load();
      } catch (err) {
        if (mountedRef.current) setError(safeAcpControlError(err, t('acpControl.actionError'), t('acpControl.redactedError')));
      } finally {
        finishAction();
      }
    },
    [beginAction, finishAction, load, t],
  );

  const openBudgetEditor = (agent: AcpControlAgentView) => {
    setBudgetEditor(agent.id);
    setBudgetForm({
      maxTokensPerDay: agent.budget.maxTokensPerDay?.toString() ?? '',
      maxCostUsdPerDay: agent.budget.maxCostUsdPerDay?.toString() ?? '',
      maxCallsPerDay: agent.budget.maxCallsPerDay?.toString() ?? '',
      maxWallMsPerDay: agent.budget.maxWallMsPerDay?.toString() ?? '',
    });
  };

  const saveBudget = async (agentId: string) => {
    if (!beginAction(agentId)) return;
    const parse = (raw: string): number | undefined => {
      const trimmed = raw.trim();
      if (trimmed === '') return undefined;
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : undefined;
    };
    const budget: AcpControlBudgetView = {
      maxTokensPerDay: parse(budgetForm.maxTokensPerDay),
      maxCostUsdPerDay: parse(budgetForm.maxCostUsdPerDay),
      maxCallsPerDay: parse(budgetForm.maxCallsPerDay),
      maxWallMsPerDay: parse(budgetForm.maxWallMsPerDay),
    };
    setError(null);
    try {
      const budgetResult = await callOpenBot('acp-control:set-budget', 'setAcpControlBudget', { agentId, budget });
      if (budgetResult === null) throw new Error(t('acpControl.actionError'));
      if (!mountedRef.current) return;
      setBudgetEditor(null);
      await load();
    } catch (err) {
      if (mountedRef.current) setError(safeAcpControlError(err, t('acpControl.actionError'), t('acpControl.redactedError')));
    } finally {
      finishAction();
    }
  };

  const loadHistory = async (agentId: string) => {
    if (!mountedRef.current) return;
    const requestId = (historyGeneration.current[agentId] ?? 0) + 1;
    historyGeneration.current[agentId] = requestId;
    try {
      const turns = await callOpenBot<AcpControlTurnView[]>('acp-control:usage', 'getAcpControlUsage', agentId);
      if (!mountedRef.current || requestId !== historyGeneration.current[agentId]) return;
      if (turns) setHistory((prev) => ({ ...prev, [agentId]: turns }));
    } catch {
      // History is advisory; a failure must not break the panel.
    }
  };

  const loadReport = async (agentId: string) => {
    if (!mountedRef.current) return;
    const requestId = (reportGeneration.current[agentId] ?? 0) + 1;
    reportGeneration.current[agentId] = requestId;
    try {
      const report = await callOpenBot<AcpControlReportView>('acp-control:report', 'getAcpControlReport', agentId, 7);
      if (!mountedRef.current || requestId !== reportGeneration.current[agentId]) return;
      if (report) setReports((prev) => ({ ...prev, [agentId]: report }));
    } catch {
      // Report is advisory; a failure must not break the panel.
    }
  };

  const agents = snapshot?.agents ?? [];

  return (
    <main className="acp-control-view" data-testid="acp-control-view" aria-labelledby="acp-control-title" aria-busy={loading || discovering || busy !== null}>
      <header className="view-header acp-control-header">
        <button type="button" className="btn secondary" data-testid="acp-control-back" aria-label={t('acpControl.back')} onClick={onBack}>←</button>
        <h2 id="acp-control-title">{t('acpControl.title')}</h2>
        <button type="button" onClick={() => void load()} disabled={loading}>
          {t('acpControl.refresh')}
        </button>
        <button type="button" data-testid="acp-control-discover" onClick={() => void discover()} disabled={discovering}>
          {discovering ? t('acpControl.discovering') : t('acpControl.discover')}
        </button>
      </header>
      <p className="view-subtitle acp-control-subtitle">{t('acpControl.subtitle')}</p>
      {error && <div className="error-banner" role="alert" aria-live="assertive" aria-atomic="true" data-testid="acp-control-error">{error}</div>}
      {loading && <p className="acp-control-loading" role="status" aria-live="polite">{t('acpControl.refresh')}…</p>}

      {snapshot && (
        <p className="acp-control-totals">
          {t('acpControl.usageToday')}: {snapshot.today.totalTokens} {t('acpControl.tokens')}, {formatCost(locale, snapshot.today.costUsd)}, {snapshot.today.calls} {t('acpControl.calls')}
          {' · '}
          {t('acpControl.usageTotal')}: {snapshot.total.totalTokens} {t('acpControl.tokens')}, {formatCost(locale, snapshot.total.costUsd)}, {snapshot.total.calls} {t('acpControl.calls')}
        </p>
      )}

      {agents.length === 0 && !loading && (
        <div className="empty-state">
          <p>{t('acpControl.noAgents')}</p>
          <p>{t('acpControl.noAgentsHint')}</p>
        </div>
      )}

      {agents.map((agent) => (
        <section key={agent.id} className="acp-control-agent" data-testid="acp-control-agent" aria-labelledby={`acp-control-agent-${agent.id}`}>
          <div className="acp-control-agent-head">
            <h3 id={`acp-control-agent-${agent.id}`} className="acp-control-agent-title">{agent.name}</h3>
            <span className={`status-badge status-${agent.status}`}>{statusLabel(t, agent.status)}</span>
            <span>{agent.enabled ? t('acpControl.enabled') : t('acpControl.disabled')}</span>
            <span>
              {t('acpControl.loginLabel')}: {agent.loggedIn ? `${t('acpControl.loggedIn')}${agent.loginLabel ? ` (${agent.loginLabel})` : ''}` : t('acpControl.notLoggedIn')}
            </span>
            {agent.agentVersion && <span>v{agent.agentVersion}</span>}
          </div>
          {agent.lastError && <p className="acp-control-error">{redactAcpControlError(agent.lastError, t('acpControl.redactedError'))}</p>}
          {agent.blocked && <p className="acp-control-blocked">{t('acpControl.blockedReason', { reasons: agent.reasons.map((reason) => budgetReasonLabel(t, reason)).join('; ') })}</p>}

          <div className="acp-control-usage">
            <span>
              {t('acpControl.usageToday')}: {agent.today.totalTokens} {t('acpControl.tokens')}, {formatCost(locale, agent.today.costUsd)}, {agent.today.calls} {t('acpControl.calls')}, {formatWallMs(t, agent.today.wallMs)}
            </span>
            <span>
              {t('acpControl.usageTotal')}: {agent.total.totalTokens} {t('acpControl.tokens')}, {formatCost(locale, agent.total.costUsd)}, {agent.total.calls} {t('acpControl.calls')}
            </span>
          </div>

          <div className="acp-control-budget">
            <strong>{t('acpControl.budgetCaps')}: </strong>
            <span>{budgetCapText(t, agent.budget) || '—'}</span>
            {agent.dimensions
              .filter((d) => d.limit !== undefined)
              .map((d) => {
                const bar = percentBar(d.fractionUsed);
                const rawMeterValue = d.fractionUsed;
                const meterValuePercent = rawMeterValue === null
                  ? undefined
                  : Math.min(100, Math.max(0, Math.round(rawMeterValue * 100)));
                const hasMeterValue = meterValuePercent !== undefined;
                return (
                  <div key={d.dimension} className="budget-meter-row">
                    <span>{dimensionLabel(t, d.dimension)}: {d.used} / {d.limit}</span>
                    <div
                      className={`budget-meter-track budget-meter-track--${bar.tone}`}
                      role={hasMeterValue ? 'meter' : undefined}
                      aria-label={hasMeterValue ? t('acpControl.meterLabel', { dimension: dimensionLabel(t, d.dimension) }) : undefined}
                      aria-valuemin={hasMeterValue ? 0 : undefined}
                      aria-valuemax={hasMeterValue ? 100 : undefined}
                      aria-valuenow={hasMeterValue ? meterValuePercent : undefined}
                    >
                      <div className={`budget-meter-fill budget-meter-fill--${bar.tone}`} style={{ width: bar.width }} />
                    </div>
                  </div>
                );
              })}
          </div>

          <div className="acp-control-actions">
            <button type="button" disabled={busy !== null} onClick={() => void runAction(agent.id, 'acp-control:set-enabled', 'setAcpControlEnabled', { agentId: agent.id, enabled: !agent.enabled })}>
              {agent.enabled ? t('acpControl.disable') : t('acpControl.enable')}
            </button>
            {agent.status !== 'running' ? (
              <button type="button" disabled={busy !== null || !agent.enabled} onClick={() => void runAction(agent.id, 'acp-control:start', 'startAcpControlAgent', agent.id)}>
                {busy === agent.id ? t('acpControl.starting') : t('acpControl.start')}
              </button>
            ) : (
              <button type="button" disabled={busy !== null} onClick={() => void runAction(agent.id, 'acp-control:stop', 'stopAcpControlAgent', agent.id)}>
                {busy === agent.id ? t('acpControl.stopping') : t('acpControl.stop')}
              </button>
            )}
            <button type="button" onClick={() => openBudgetEditor(agent)}>{t('acpControl.setBudget')}</button>
            <button type="button" onClick={() => void loadHistory(agent.id)}>{t('acpControl.historyTitle')}</button>
            <button type="button" data-testid={`acp-control-report-${agent.id}`} onClick={() => void loadReport(agent.id)}>{t('acpControl.report')}</button>
          </div>

          {budgetEditor === agent.id && (
            <div className="acp-control-budget-form">
              <label>
                {t('acpControl.tokensPerDay')}
                <input type="number" min="1" value={budgetForm.maxTokensPerDay} onChange={(e) => setBudgetForm((f) => ({ ...f, maxTokensPerDay: e.target.value }))} />
              </label>
              <label>
                {t('acpControl.costPerDay')}
                <input type="number" min="0" step="0.01" value={budgetForm.maxCostUsdPerDay} onChange={(e) => setBudgetForm((f) => ({ ...f, maxCostUsdPerDay: e.target.value }))} />
              </label>
              <label>
                {t('acpControl.callsPerDay')}
                <input type="number" min="1" value={budgetForm.maxCallsPerDay} onChange={(e) => setBudgetForm((f) => ({ ...f, maxCallsPerDay: e.target.value }))} />
              </label>
              <label>
                {t('acpControl.wallPerDay')}
                <input type="number" min="1" value={budgetForm.maxWallMsPerDay} onChange={(e) => setBudgetForm((f) => ({ ...f, maxWallMsPerDay: e.target.value }))} />
              </label>
              <button type="button" disabled={busy !== null} onClick={() => void saveBudget(agent.id)}>{t('acpControl.setBudget')}</button>
            </div>
          )}

          {reports[agent.id] && (
            <div className="acp-control-report">
              <strong>{t('acpControl.reportTitle', { days: 7 })}</strong>
              <div className="acp-control-table-scroll" role="region" aria-label={t('acpControl.reportTitle', { days: 7 })} tabIndex={0}>
                <table>
                <thead>
                  <tr>
                    <th>{t('acpControl.day')}</th>
                    <th>{t('acpControl.tokens')}</th>
                    <th>{t('acpControl.cost')}</th>
                    <th>{t('acpControl.calls')}</th>
                    <th>{t('acpControl.wallTime')}</th>
                  </tr>
                </thead>
                <tbody>
                  {reports[agent.id].days.map((day) => (
                    <tr key={day.day}>
                      <td>{formatReportDate(locale, day.day)}{day.blocked ? ` (${t('acpControl.statusBlocked')})` : ''}</td>
                      <td>{day.summary.totalTokens}</td>
                      <td>{formatCost(locale, day.summary.costUsd)}</td>
                      <td>{day.summary.calls}</td>
                      <td>{formatWallMs(t, day.summary.wallMs)}</td>
                    </tr>
                  ))}
                </tbody>
                </table>
              </div>
              <strong>{t('acpControl.alertsTitle')}</strong>
              {reports[agent.id].alerts.length === 0 ? (
                <p>{t('acpControl.emptyAlerts')}</p>
              ) : (
                <ul>
                  {reports[agent.id].alerts.map((alert) => (
                    <li key={alert.id}>
                      {formatDateTime(locale, alert.at)} [{alertKindLabel(t, alert.kind)}] {alert.reasons.map((reason) => budgetReasonLabel(t, reason)).join('; ')}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {history[agent.id] && (
            <div className="acp-control-history">
              <strong>{t('acpControl.historyTitle')}</strong>
              {history[agent.id].length === 0 ? (
                <p>{t('acpControl.emptyHistory')}</p>
              ) : (
                <ul>
                  {history[agent.id].slice(-5).reverse().map((turn) => (
                    <li key={turn.id}>
                      {formatDateTime(locale, turn.at)} · {turnStatusLabel(t, turn.status)} · {turn.inputTokens + turn.outputTokens} {t('acpControl.tokens')}, {formatCost(locale, turn.costUsd)}, {formatWallMs(t, turn.durationMs)} · {t('acpControl.stopReasonLabel')}: {stopReasonLabel(t, turn.stopReason)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      ))}

      {discovered.length > 0 && (
        <section className="acp-control-discovered" aria-labelledby="acp-control-discovered-title" data-testid="acp-control-discovered">
          <h3 id="acp-control-discovered-title">{t('acpControl.discover')}</h3>
          <p className="acp-control-discovery-summary" role="status" aria-live="polite" aria-atomic="true">
            {t('acpControl.discoveryCount', { count: String(discovered.length) })}
          </p>
          <ul>
            {discovered.map((found) => (
              <li key={found.backendId}>
                <strong>{found.name}</strong>
                {' — '}
                {found.installed ? found.resolvedPath ?? found.command : t('acpControl.notInstalled')}
                {found.speaksAcp && ` — ${t('acpControl.speaksAcp')}`}
                {found.loggedIn ? ` — ${t('acpControl.loggedIn')}${found.loginLabel ? ` (${found.loginLabel})` : ''}` : ` — ${t('acpControl.notLoggedIn')}`}
                {found.alreadyRegistered ? (
                  <span> — {t('acpControl.registered')}</span>
                ) : (
                  found.installed && (
                    <button type="button" disabled={busy !== null} onClick={() => void runAction(found.backendId, 'acp-control:register', 'registerAcpControlAgent', found.backendId)}>
                      {t('acpControl.register')}
                    </button>
                  )
                )}
                {found.error && <span> — {redactAcpControlError(found.error, t('acpControl.redactedError'))}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
