/**
 * DashboardView — local runtime operations console.
 *
 * Data is sourced from the existing local usage, harness, memory,
 * Composio and automation stores. No network request or new IPC.
 * Keep the surface honest: this view reports aggregates, not a
 * fabricated live event stream.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BotConfigLike,
  ComposioStateView,
  HarnessThreadLogView,
  SpendStatusData,
} from '../types';
import { useLocale, useT } from '../i18n/useT';
import { aggregateDashboard, type DashboardLogEntry, type DashboardStats } from './dashboardStats';
import './DashboardView.css';

interface Props {
  bots: BotConfigLike[];
  onBack: () => void;
  onOpenBot: (botId: string) => void;
  onOpenEventLog: () => void;
  onOpenMemory: () => void;
  onOpenAutomations: () => void;
  onOpenConnectedApps: () => void;
}

const LOG_LIMIT = 100;

async function callOpenBot<T>(method: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[method];
  if (typeof fn !== 'function') return null;
  return (await (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args)) as T;
}

function formatNumber(n: number): string {
  return n.toLocaleString();
}

function formatCost(costUsd: number | null): string {
  if (costUsd === null) return '—';
  return `$${costUsd.toFixed(2)}`;
}

export default function DashboardView({
  bots,
  onBack,
  onOpenBot,
  onOpenEventLog,
  onOpenMemory,
  onOpenAutomations,
  onOpenConnectedApps,
}: Props) {
  const t = useT();
  const locale = useLocale();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const refreshSequenceRef = useRef(0);
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    const requestId = ++refreshSequenceRef.current;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    setRefreshError('');
    setRefreshMessage(t('dashboard.loading'));
    try {
      const entries: DashboardLogEntry[] = [];
      const usageByBot: Record<string, { today?: { inputTokens?: number; outputTokens?: number; costUsd?: number | null } }> = {};
      const memoryBlocksByBot: Record<string, number> = {};
      await Promise.all(
        bots.map(async (bot) => {
          const [usage, log, memory] = await Promise.all([
            callOpenBot<SpendStatusData>('getUsage', bot.id),
            callOpenBot<HarnessThreadLogView>('getHarnessThreadLog', {
              threadId: bot.id,
              limit: LOG_LIMIT,
            }),
            callOpenBot<{ total: number }>('getMemoryStatus', { botId: bot.id }),
          ]);
          if (usage?.today) {
            usageByBot[bot.id] = {
              today: {
                inputTokens: usage.today.inputTokens,
                outputTokens: usage.today.outputTokens,
                costUsd: usage.today.costUsd,
              },
            };
          }
          if (typeof memory?.total === 'number') memoryBlocksByBot[bot.id] = memory.total;
          for (const entry of log?.entries ?? []) {
            entries.push({
              at: entry.at,
              botId: entry.botId,
              kind: entry.kind,
              payload: entry.payload,
            });
          }
        }),
      );
      const [composio, automations] = await Promise.all([
        callOpenBot<ComposioStateView>('getComposioState'),
        callOpenBot<unknown[]>('listAutomations'),
      ]);
      if (requestId !== refreshSequenceRef.current) return;
      setStats(
        aggregateDashboard({
          entries,
          botIds: bots.map((b) => b.id),
          usageByBot,
          memoryBlocksByBot,
          composioApps: composio?.apps ?? [],
          automationsTotal: Array.isArray(automations) ? automations.length : 0,
        }),
      );
      hasLoadedRef.current = true;
      setLoading(false);
      setRefreshing(false);
      setRefreshError('');
      setRefreshMessage(t('dashboard.updated'));
    } catch {
      if (requestId === refreshSequenceRef.current) {
        const message = t('dashboard.refreshError');
        setRefreshError(message);
        setRefreshMessage(message);
      }
    } finally {
      if (requestId === refreshSequenceRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [bots, t]);

  useEffect(() => {
    void refresh();
    return () => {
      refreshSequenceRef.current += 1;
    };
  }, [refresh]);

  const botName = (botId: string): string =>
    bots.find((b) => b.id === botId)?.name ?? botId;

  const todayLabel = new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(new Date());

  const primaryMetrics = stats
    ? [
        { id: 'bots', label: t('dashboard.bots'), value: formatNumber(stats.botsTotal) },
        { id: 'runs', label: t('dashboard.runsToday'), value: formatNumber(stats.runsToday) },
        { id: 'tokens', label: t('dashboard.tokensToday'), value: formatNumber(stats.tokensToday), hint: formatCost(stats.costUsdToday) },
        { id: 'tools', label: t('dashboard.toolCallsToday'), value: formatNumber(stats.toolCallsToday) },
        { id: 'errors', label: t('dashboard.errorsToday'), value: formatNumber(stats.errorsToday), alert: stats.errorsToday > 0 },
      ]
    : [];

  const resources = stats
    ? [
        { id: 'memory', label: t('dashboard.memoryBlocks'), value: formatNumber(stats.memoryBlocks), onClick: onOpenMemory },
        { id: 'router', label: t('dashboard.routerDecisions'), value: formatNumber(stats.routerDecisions), hint: t('dashboard.routerDecisionsToday', { count: String(stats.routerDecisionsToday) }) },
        { id: 'connected', label: t('dashboard.composioConnected'), value: formatNumber(stats.composioConnected), onClick: onOpenConnectedApps },
        { id: 'automations', label: t('dashboard.automations'), value: formatNumber(stats.automationsTotal), onClick: onOpenAutomations },
      ]
    : [];

  const maxToolCalls = Math.max(1, ...((stats?.topToolsToday ?? []).map((row) => row.calls)));

  return (
    <main className="main dashboard-view" data-testid="dashboard-view" aria-labelledby="dashboard-heading" aria-busy={loading || refreshing}>
      <span className="dashboard-view__live-status" role="status" aria-live="polite" aria-atomic="true">{loading || refreshing ? t('dashboard.loading') : refreshMessage}</span>
      <header className="dashboard-view__header">
        <div className="dashboard-view__heading">
          <h2 id="dashboard-heading">{t('dashboard.title')}</h2>
          <p className="dashboard-view__date">{todayLabel}</p>
        </div>
        <div className="dashboard-view__header-actions">
          <button type="button" className="btn secondary dashboard-view__refresh" data-testid="dashboard-refresh" onClick={() => void refresh()} disabled={loading || refreshing}>
            {t('fleet.refresh')}
          </button>
          <button type="button" className="btn secondary dashboard-view__back" onClick={onBack}>
            {t('dashboard.back')}
          </button>
        </div>
      </header>

      {refreshError && <p className="error" data-testid="dashboard-refresh-error">{refreshError}</p>}
      {loading && (
        <p className="dashboard-view__loading" aria-hidden="true">
          {t('dashboard.loading')}
        </p>
      )}

      {!loading && stats && (
        <>
          <section className="dashboard-primary-metrics" data-testid="dashboard-primary-metrics" aria-label={t('dashboard.primaryMetrics')}>
            {primaryMetrics.map((metric, index) => (
              <div
                key={metric.id}
                className={'dashboard-primary-metric' + (metric.alert ? ' dashboard-primary-metric--alert' : '')}
                data-testid="dashboard-metric"
                data-metric={metric.id}
              >
                <span className="dashboard-primary-metric__label">{metric.label}</span>
                <strong className="dashboard-primary-metric__value">{metric.value}</strong>
                {metric.hint && <span className="dashboard-primary-metric__hint">{metric.hint}</span>}
                {index === 0 && <span className="dashboard-primary-metric__index">01</span>}
              </div>
            ))}
          </section>

          <section className="dashboard-resource-rail" data-testid="dashboard-resource-rail" aria-label={t('dashboard.resources')}>
            {resources.map((resource) => {
              const content = (
                <>
                  <span className="dashboard-resource__label">{resource.label}</span>
                  <strong className="dashboard-resource__value">{resource.value}</strong>
                  {resource.hint && <span className="dashboard-resource__hint">{resource.hint}</span>}
                </>
              );
              return resource.onClick ? (
                <button
                  key={resource.id}
                  type="button"
                  className="dashboard-resource dashboard-resource--action"
                  data-testid="dashboard-resource"
                  data-resource={resource.id}
                  aria-label={`${resource.label}: ${resource.value}`}
                  onClick={resource.onClick}
                >
                  {content}
                  <span className="dashboard-resource__open" aria-hidden="true">↗</span>
                </button>
              ) : (
                <div key={resource.id} className="dashboard-resource" data-testid="dashboard-resource" data-resource={resource.id}>
                  {content}
                </div>
              );
            })}
          </section>

          <div className="dashboard-operations-grid">
            <section className="dashboard-operations-section dashboard-operations-section--tools" aria-labelledby="dashboard-tools-heading">
              <header className="dashboard-section-heading">
                <div>
                  <span className="dashboard-section-heading__index">01 / TOOLING</span>
                  <h3 id="dashboard-tools-heading">{t('dashboard.topToolsToday')}</h3>
                </div>
                <span className="dashboard-section-heading__count">{stats.topToolsToday.length.toString().padStart(2, '0')}</span>
              </header>
              {stats.topToolsToday.length === 0 ? (
                <div className="dashboard-tool-empty" data-testid="dashboard-tool-empty">
                  <span className="dashboard-tool-empty__mark" aria-hidden="true">∅</span>
                  <p>{t('dashboard.noToolCallsToday')}</p>
                  <button type="button" className="dashboard-inline-action" onClick={onOpenEventLog}>
                    {t('dashboard.openEventLog')} <span aria-hidden="true">↗</span>
                  </button>
                </div>
              ) : (
                <ol className="dashboard-tool-list">
                  {stats.topToolsToday.map((row, index) => (
                    <li key={row.tool} className="dashboard-tool-row">
                      <span className="dashboard-tool-row__rank">{String(index + 1).padStart(2, '0')}</span>
                      <code className="dashboard-tool-name">{row.tool}</code>
                      <span className="dashboard-tool-track" aria-hidden="true">
                        <span className={`dashboard-tool-track__fill dashboard-tool-track__fill--${Math.max(1, Math.min(10, Math.round((row.calls / maxToolCalls) * 10))) }`} />
                      </span>
                      <span className="dashboard-tool-count">{formatNumber(row.calls)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="dashboard-operations-section dashboard-operations-section--agents" aria-labelledby="dashboard-bots-heading">
              <header className="dashboard-section-heading">
                <div>
                  <span className="dashboard-section-heading__index">02 / AGENTS</span>
                  <h3 id="dashboard-bots-heading">{t('dashboard.perBotToday')}</h3>
                </div>
                <span className="dashboard-section-heading__count">{stats.runsTodayByBot.length.toString().padStart(2, '0')}</span>
              </header>
              {stats.runsTodayByBot.length === 0 ? (
                <p className="dashboard-agent-empty">{t('dashboard.noBots')}</p>
              ) : (
                <div className="dashboard-table-wrap" role="region" tabIndex={0} aria-label={t('dashboard.perBotToday')}>
                  <table className="dashboard-table">
                    <thead>
                      <tr>
                        <th scope="col">{t('dashboard.botColumn')}</th>
                        <th scope="col" className="dashboard-table__number">{t('dashboard.runsColumn')}</th>
                        <th scope="col" className="dashboard-table__number">{t('dashboard.toolCallsColumn')}</th>
                        <th scope="col" className="dashboard-table__number">{t('dashboard.errorsColumn')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.runsTodayByBot.map((row) => (
                        <tr key={row.botId}>
                          <td>
                            <button type="button" className="dashboard-bot-link" onClick={() => onOpenBot(row.botId)}>
                              <span className="dashboard-bot-link__dot" aria-hidden="true" />
                              {botName(row.botId)}
                            </button>
                          </td>
                          <td className="dashboard-table__number">{row.runs}</td>
                          <td className="dashboard-table__number">{row.toolCalls}</td>
                          <td className={'dashboard-table__number' + (row.errors > 0 ? ' dashboard-table__number--alert' : '')}>{row.errors}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <footer className="dashboard-view__footer">
            <span className="dashboard-view__source">OPEN BOT / LOCAL AGENT RUNTIME</span>
            <button type="button" className="dashboard-view__event-log" onClick={onOpenEventLog}>
              {t('dashboard.openEventLog')} <span aria-hidden="true">↗</span>
            </button>
          </footer>
        </>
      )}
    </main>
  );
}
