/**
 * DashboardView (v0.96, Team T6) — the overview screen.
 *
 * One glance at the whole app: how many bots, how many runs today,
 * estimated tokens, memory blocks, router decisions, Composio
 * connections, automations — plus the top tools today and a per-bot
 * table. Everything comes from stores the app already has
 * (harness thread log, usage, memory status, Composio state,
 * automations); the view makes no network call and adds no IPC.
 *
 * A source that is unavailable (preload not exposing it yet, or an
 * IPC error) contributes nothing instead of breaking the screen —
 * the card shows "—" and the view still renders the rest.
 */
import { useEffect, useState } from 'react';
import './DashboardView.css';
import type {
  BotConfigLike,
  ComposioStateView,
  HarnessThreadLogView,
  SpendStatusData,
} from '../types';
import { useT } from '../i18n/useT';
import { getLocale } from '../i18n';
import { aggregateDashboard, type DashboardLogEntry, type DashboardStats } from './dashboardStats';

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
  try {
    return (await (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args)) as T;
  } catch {
    return null;
  }
}

function formatNumber(n: number): string {
  return n.toLocaleString(getLocale());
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
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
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
      if (!alive) return;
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
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [bots]);

  const botName = (botId: string): string =>
    bots.find((b) => b.id === botId)?.name ?? botId;

  const cards: Array<{ label: string; value: string; hint?: string; onClick?: () => void }> = stats
    ? [
        { label: t('dashboard.bots'), value: formatNumber(stats.botsTotal) },
        { label: t('dashboard.runsToday'), value: formatNumber(stats.runsToday) },
        {
          label: t('dashboard.tokensToday'),
          value: formatNumber(stats.tokensToday),
          hint: formatCost(stats.costUsdToday),
        },
        { label: t('dashboard.toolCallsToday'), value: formatNumber(stats.toolCallsToday) },
        { label: t('dashboard.errorsToday'), value: formatNumber(stats.errorsToday) },
        {
          label: t('dashboard.memoryBlocks'),
          value: formatNumber(stats.memoryBlocks),
          onClick: onOpenMemory,
        },
        {
          label: t('dashboard.routerDecisions'),
          value: formatNumber(stats.routerDecisions),
          hint: t('dashboard.routerDecisionsToday', { count: String(stats.routerDecisionsToday) }),
        },
        {
          label: t('dashboard.composioConnected'),
          value: formatNumber(stats.composioConnected),
          onClick: onOpenConnectedApps,
        },
        {
          label: t('dashboard.automations'),
          value: formatNumber(stats.automationsTotal),
          onClick: onOpenAutomations,
        },
      ]
    : [];
  const maxToolCalls = stats
    ? Math.max(1, ...stats.topToolsToday.map((row) => row.calls))
    : 1;

  return (
    <main className="main dashboard-view" data-testid="dashboard-view" aria-labelledby="dashboard-heading" aria-busy={loading}>
      <header className="dashboard-header">
        <div className="dashboard-heading">
          <h2 id="dashboard-heading">{t('dashboard.title')}</h2>
        </div>
        <div className="dashboard-header-actions">
          <button type="button" className="btn secondary dashboard-header-button" onClick={onOpenEventLog}>
            {t('dashboard.openEventLog')}
          </button>
          <button type="button" className="btn secondary dashboard-header-button" onClick={onBack}>
            {t('dashboard.back')}
          </button>
        </div>
      </header>

      {loading && (
        <div className="dashboard-loading" role="status" aria-live="polite" aria-atomic="true" data-testid="dashboard-loading">
          <span className="dashboard-loading-indicator" aria-hidden="true" />
          <span>{t('dashboard.loading')}</span>
          <div className="dashboard-skeleton-grid" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className="dashboard-skeleton-card" />
            ))}
          </div>
        </div>
      )}

      {!loading && stats && (
        <>
          <section className="dashboard-metrics" aria-label={t('dashboard.title')}>
            {cards.map((card) => {
              const content = (
                <>
                  <span className="dashboard-metric-label">{card.label}</span>
                  <span className="dashboard-metric-value">{card.value}</span>
                  {card.hint && <span className="dashboard-metric-hint">{card.hint}</span>}
                </>
              );

              return card.onClick ? (
                <button
                  key={card.label}
                  type="button"
                  className="dashboard-metric dashboard-metric-action"
                  data-testid="dashboard-card"
                  aria-label={`${card.label}: ${card.value}`}
                  onClick={card.onClick}
                >
                  {content}
                  <span className="dashboard-metric-action-mark" aria-hidden="true">↗</span>
                </button>
              ) : (
                <article key={card.label} className="dashboard-metric" data-testid="dashboard-card">
                  {content}
                </article>
              );
            })}
          </section>

          <div className="dashboard-detail-grid">
            <section className="dashboard-panel" aria-labelledby="dashboard-tools-heading">
              <div className="dashboard-panel-header">
                <h3 id="dashboard-tools-heading">{t('dashboard.topToolsToday')}</h3>
              </div>
              {stats.topToolsToday.length === 0 ? (
                <p className="dashboard-empty">{t('dashboard.noToolCallsToday')}</p>
              ) : (
                <ol className="dashboard-tools-list">
                  {stats.topToolsToday.map((row, index) => {
                    const share = Math.max(4, Math.round((row.calls / maxToolCalls) * 100));
                    return (
                      <li key={row.tool} className="dashboard-tool-row">
                        <span className="dashboard-tool-rank" aria-hidden="true">{index + 1}</span>
                        <div className="dashboard-tool-content">
                          <div className="dashboard-tool-summary">
                            <code className="dashboard-tool-name">{row.tool}</code>
                            <span className="dashboard-tool-count">
                              {t('dashboard.callsCount', { count: String(row.calls) })}
                            </span>
                          </div>
                          <div className="dashboard-tool-track" aria-hidden="true">
                            <span className="dashboard-tool-fill" style={{ width: `${share}%` }} />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <section className="dashboard-panel" aria-labelledby="dashboard-bots-heading">
              <div className="dashboard-panel-header">
                <h3 id="dashboard-bots-heading">{t('dashboard.perBotToday')}</h3>
              </div>
              {stats.runsTodayByBot.length === 0 ? (
                <p className="dashboard-empty">{t('dashboard.noBots')}</p>
              ) : (
                <div
                  className="dashboard-table-wrap"
                  role="region"
                  aria-label={t('dashboard.perBotToday')}
                  tabIndex={0}
                >
                  <table className="dashboard-table">
                    <caption className="dashboard-sr-only">{t('dashboard.perBotToday')}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t('dashboard.botColumn')}</th>
                        <th scope="col">{t('dashboard.runsColumn')}</th>
                        <th scope="col">{t('dashboard.toolCallsColumn')}</th>
                        <th scope="col">{t('dashboard.errorsColumn')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.runsTodayByBot.map((row) => (
                        <tr key={row.botId}>
                          <td>
                            <button
                              type="button"
                              className="dashboard-bot-link"
                              onClick={() => onOpenBot(row.botId)}
                            >
                              {botName(row.botId)}
                            </button>
                          </td>
                          <td className="dashboard-table-number">{formatNumber(row.runs)}</td>
                          <td className="dashboard-table-number">{formatNumber(row.toolCalls)}</td>
                          <td className="dashboard-table-number">{formatNumber(row.errors)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
