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
 * IPC error) contributes nothing instead of breaking the screen — a
 * card shows the aggregate the available local sources can support.
 */
import { useEffect, useState } from 'react';
import type {
  BotConfigLike,
  ComposioStateView,
  HarnessThreadLogView,
  SpendStatusData,
} from '../types';
import { useT } from '../i18n/useT';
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
  try {
    return (await (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args)) as T;
  } catch {
    return null;
  }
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
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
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

  return (
    <main className="main dashboard-view" data-testid="dashboard-view" aria-labelledby="dashboard-heading">
      <header className="dashboard-view__header">
        <h2 id="dashboard-heading">{t('dashboard.title')}</h2>
        <button type="button" className="btn secondary dashboard-view__back" onClick={onBack}>
          {t('dashboard.back')}
        </button>
      </header>

      {loading && (
        <p className="dashboard-view__loading" role="status" aria-live="polite">
          {t('dashboard.loading')}
        </p>
      )}

      {!loading && stats && (
        <>
          <section className="dashboard-card-grid" aria-label={t('dashboard.title')}>
            {cards.map((card) => {
              const content = (
                <>
                  <span className="dashboard-card__label">{card.label}</span>
                  <strong className="dashboard-card__value">{card.value}</strong>
                  {card.hint && <span className="dashboard-card__hint">{card.hint}</span>}
                </>
              );
              return card.onClick ? (
                <button
                  key={card.label}
                  type="button"
                  className="dashboard-card dashboard-card--action"
                  data-testid="dashboard-card"
                  aria-label={`${card.label}: ${card.value}`}
                  onClick={card.onClick}
                >
                  {content}
                </button>
              ) : (
                <article key={card.label} className="dashboard-card" data-testid="dashboard-card">
                  {content}
                </article>
              );
            })}
          </section>

          <div className="dashboard-detail-grid">
            <section className="dashboard-section" aria-labelledby="dashboard-tools-heading">
              <h3 id="dashboard-tools-heading">{t('dashboard.topToolsToday')}</h3>
              {stats.topToolsToday.length === 0 ? (
                <p className="empty">{t('dashboard.noToolCallsToday')}</p>
              ) : (
                <ul className="dashboard-tool-list">
                  {stats.topToolsToday.map((row) => (
                    <li key={row.tool} className="dashboard-tool-row">
                      <code className="dashboard-tool-name">{row.tool}</code>
                      <span className="dashboard-tool-count">
                        {t('dashboard.callsCount', { count: String(row.calls) })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dashboard-section" aria-labelledby="dashboard-bots-heading">
              <h3 id="dashboard-bots-heading">{t('dashboard.perBotToday')}</h3>
              {stats.runsTodayByBot.length === 0 ? (
                <p className="empty">{t('dashboard.noBots')}</p>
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
                            <button
                              type="button"
                              className="dashboard-bot-link"
                              onClick={() => onOpenBot(row.botId)}
                            >
                              {botName(row.botId)}
                            </button>
                          </td>
                          <td className="dashboard-table__number">{row.runs}</td>
                          <td className="dashboard-table__number">{row.toolCalls}</td>
                          <td className="dashboard-table__number">{row.errors}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <footer className="dashboard-view__footer">
            <button
              type="button"
              className="btn secondary dashboard-view__event-log"
              onClick={onOpenEventLog}
            >
              {t('dashboard.openEventLog')}
            </button>
          </footer>
        </>
      )}
    </main>
  );
}
