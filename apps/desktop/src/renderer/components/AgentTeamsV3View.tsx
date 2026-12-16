import { useCallback, useEffect, useRef, useState } from 'react';
import type { TeamV3Dashboard } from '@open-bot/core';
import { useT } from '../i18n/useT';
import { redactToolEventValue } from './toolEventRedaction';
import './AgentTeamsV3View.css';

/**
 * Agent Teams v3 - dashboard (v1.11, Team T3).
 *
 * Team board v3: team list + detail of the selected team - lead mode
 * (delegate/implement) + lead status board, dependency waves, teammate
 * panes in tmux style (one pane per teammate, watch their log/output
 * directly), challenges between teammates, team conversation log,
 * linear token-cost warning (shown before creating a team), agent-view
 * background sessions.
 *
 * Data is read over IPC `agent-teams-v3:dashboard` (read-only -
 * teams are created and tasks claimed by agents through the
 * teams_v3_* tools); when IPC is unavailable (running outside
 * Electron) it shows the empty state instead of crashing.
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

export default function AgentTeamsV3View({ onBack }: Props) {
  const t = useT();
  const [dashboards, setDashboards] = useState<TeamV3Dashboard[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestGeneration = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestGeneration.current;
    setLoading(true);
    setError(null);
    try {
      const list = await callOpenBot<TeamV3Dashboard[]>(
        'agent-teams-v3:dashboard',
        'agentTeamsV3Dashboard',
      );
      if (requestId !== requestGeneration.current) return;
      const next = list ?? [];
      setDashboards(next);
      setSelectedId((currentId) => {
        if (next.length > 0 && !next.some((d) => d.teamId === currentId)) {
          return next[0].teamId;
        }
        return next.length === 0 ? null : currentId;
      });
    } catch {
      if (requestId !== requestGeneration.current) return;
      setError(t('teamsV3.loadError'));
    } finally {
      if (requestId === requestGeneration.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    return () => {
      requestGeneration.current += 1;
    };
  }, [load]);

  const selected = dashboards.find((d) => d.teamId === selectedId) ?? null;

  // Convert persisted enum values to localized labels at the renderer boundary.
  // The IPC/schema values remain stable for tools and storage; only presentation changes.
  const teamStatusLabels: Record<TeamV3Dashboard['status'], string> = {
    active: t('teamsV3.teamStatus.active'),
    paused: t('teamsV3.teamStatus.paused'),
    completed: t('teamsV3.teamStatus.completed'),
    dissolved: t('teamsV3.teamStatus.dissolved'),
  };
  const teammateRoleLabels: Record<TeamV3Dashboard['leadBoard'][number]['role'], string> = {
    lead: t('teamsV3.teammateRole.lead'),
    teammate: t('teamsV3.teammateRole.teammate'),
  };
  const teammateStateLabels: Record<TeamV3Dashboard['leadBoard'][number]['status'], string> = {
    idle: t('teamsV3.teammateState.idle'),
    working: t('teamsV3.teammateState.working'),
    waiting: t('teamsV3.teammateState.waiting'),
    blocked: t('teamsV3.teammateState.blocked'),
    done: t('teamsV3.teammateState.done'),
    failed: t('teamsV3.teammateState.failed'),
  };
  const waveStateLabels: Record<TeamV3Dashboard['waves'][number]['status'], string> = {
    pending: t('teamsV3.waveState.pending'),
    active: t('teamsV3.waveState.active'),
    done: t('teamsV3.waveState.done'),
  };
  const challengeStateLabels: Record<TeamV3Dashboard['challenges'][number]['status'], string> = {
    open: t('teamsV3.challengeState.open'),
    answered: t('teamsV3.challengeState.answered'),
    resolved: t('teamsV3.challengeState.resolved'),
  };
  const conversationKindLabels: Record<TeamV3Dashboard['conversation'][number]['kind'], string> = {
    message: t('teamsV3.conversationKind.message'),
    challenge: t('teamsV3.conversationKind.challenge'),
    'challenge-answer': t('teamsV3.conversationKind.challengeAnswer'),
    'challenge-resolved': t('teamsV3.conversationKind.challengeResolved'),
    'mode-switch': t('teamsV3.conversationKind.modeSwitch'),
    'wave-advance': t('teamsV3.conversationKind.waveAdvance'),
    'wave-blocked': t('teamsV3.conversationKind.waveBlocked'),
    'file-override': t('teamsV3.conversationKind.fileOverride'),
    lifecycle: t('teamsV3.conversationKind.lifecycle'),
    'team-created': t('teamsV3.conversationKind.teamCreated'),
    'teammate-spawned': t('teamsV3.conversationKind.teammateSpawned'),
  };

  return (
    <main className="main agent-teams-v3-view" data-testid="agent-teams-v3-view" aria-busy={loading}>
      <header className="agent-teams-v3-header">
        <button type="button" className="btn secondary agent-teams-v3-back" onClick={onBack}>
          {t('teamsV3.back')}
        </button>
        <div className="agent-teams-v3-heading">
          <h2>{t('teamsV3.title')}</h2>
        </div>
        <button
          type="button"
          className="btn secondary agent-teams-v3-refresh"
          onClick={() => void load()}
          disabled={loading}
        >
          {t('teamsV3.refresh')}
        </button>
      </header>
      {loading ? (
        <p className="agent-teams-v3-state" role="status">{t('teamsV3.loading')}</p>
      ) : error ? (
        <p className="agent-teams-v3-state agent-teams-v3-error" role="alert">{error}</p>
      ) : dashboards.length === 0 ? (
        <section className="agent-teams-v3-empty agent-teams-v3-panel">
          <h3>{t('teamsV3.empty')}</h3>
          <p>{t('teamsV3.emptyHint')}</p>
          <p className="agent-teams-v3-empty-note">
            {t('teamsV3.costWarning')} {t('teamsV3.oneTeamPerSession')} {t('teamsV3.noSubTeams')}
          </p>
        </section>
      ) : (
        <div className="agent-teams-v3-content">
          <div className="agent-teams-v3-selector" role="group" aria-label={t('teamsV3.title')} data-testid="agent-teams-v3-selector">
            {dashboards.map((d) => (
              <button
                key={d.teamId}
                type="button"
                className="btn secondary agent-teams-v3-team"
                aria-pressed={d.teamId === selectedId}
                data-testid={`agent-teams-v3-team-${d.teamId}`}
                onClick={() => setSelectedId(d.teamId)}
              >
                {String(redactToolEventValue(d.teamName))} ({teamStatusLabels[d.status]})
              </button>
            ))}
          </div>
          {selected && (
            <div className="agent-teams-v3-detail">
              <section className="agent-teams-v3-panel agent-teams-v3-summary" aria-labelledby="agent-teams-v3-summary-title">
                <div className="agent-teams-v3-summary-heading">
                  <h3 id="agent-teams-v3-summary-title">
                    {String(redactToolEventValue(selected.teamName))} — {String(redactToolEventValue(selected.goal))}
                  </h3>
                </div>
                <div className="agent-teams-v3-summary-grid">
                  <p className="agent-teams-v3-lead-mode">
                    {t('teamsV3.leadMode')}:{' '}
                    {selected.leadMode === 'delegate' ? t('teamsV3.delegateMode') : t('teamsV3.implementMode')}.{' '}
                    {t('teamsV3.switchModeHint')}
                  </p>
                  <div className="agent-teams-v3-cost-card">
                    <p className="agent-teams-v3-cost">
                      {t('teamsV3.costLinear')}: {t('teamsV3.costTotal')}{' '}
                      {selected.cost.estimatedTokens.toLocaleString('en-US')} token ({t('teamsV3.costEstimate')}), x
                      {selected.cost.multiplier} — {t('teamsV3.costWarning')}
                    </p>
                    <div className="agent-teams-v3-warning-list">
                      {selected.cost.warnings.map((w) => (
                        <p key={w} className="agent-teams-v3-warning">{String(redactToolEventValue(w))}</p>
                      ))}
                      {selected.sizeWarnings.map((w) => (
                        <p key={w} className="agent-teams-v3-warning">{String(redactToolEventValue(w))}</p>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              <section className="agent-teams-v3-panel" aria-labelledby="agent-teams-v3-teammates-title">
                <h4 id="agent-teams-v3-teammates-title" className="agent-teams-v3-section-title">
                  {t('teamsV3.teammateStatus')} ({selected.leadBoard.length})
                </h4>
                <ul className="agent-teams-v3-teammate-list">
                {selected.leadBoard.map((b) => (
                  <li key={b.id} className="agent-teams-v3-teammate">
                    <strong>{String(redactToolEventValue(b.name))}</strong> ({b.role === 'lead' ? teammateRoleLabels.lead : teammateStateLabels[b.status]})
                    {b.currentTaskTitle ? ` — ${String(redactToolEventValue(b.currentTaskTitle))}` : ''}
                    {b.currentWave !== undefined ? ` — ${t('teamsV3.wave')} ${b.currentWave + 1}` : ''}
                    {b.unreadMessages > 0 ? ` — ${b.unreadMessages} ${t('teamsV2.unread')}` : ''}
                    {b.openChallenges > 0 ? ` — ${b.openChallenges} ${t('teamsV3.challenge')}` : ''}
                  </li>
                ))}
                </ul>
              </section>

              <section className="agent-teams-v3-panel" aria-labelledby="agent-teams-v3-waves-title">
                <h4 id="agent-teams-v3-waves-title" className="agent-teams-v3-section-title">
                  {t('teamsV3.waves')} — {t('teamsV3.currentWave')} {selected.currentWaveIndex + 1}/
                  {selected.waves.length}
                </h4>
                <ul className="agent-teams-v3-wave-list">
                {selected.waves.map((w) => (
                  <li key={w.index} className="agent-teams-v3-wave">
                    <strong>{t('teamsV3.wave')} {w.index + 1}</strong>
                    <span>{waveStateLabels[w.status]} — {t('teamsV3.lifecycle')}: {w.closedCount}/{w.taskIds.length} {t('teamsV3.closed')}</span>
                    <span className={w.claimable ? 'agent-teams-v3-wave-ready' : 'agent-teams-v3-wave-blocked'}>
                      {w.claimable ? t('teamsV3.waveReady') : t('teamsV3.waveBlocked')}
                    </span>
                  </li>
                ))}
                </ul>
              </section>

              <section className="agent-teams-v3-panel" aria-labelledby="agent-teams-v3-panes-title">
                <h4 id="agent-teams-v3-panes-title" className="agent-teams-v3-section-title">
                  {t('teamsV3.panes')} ({selected.paneGrid.rows}x{selected.paneGrid.cols})
                </h4>
                <div className="agent-teams-v3-pane-grid">
                {selected.panes.map((pane) => (
                  <article className="agent-teams-v3-pane" key={pane.teammateId}>
                    <strong>
                      [{pane.row},{pane.col}] {String(redactToolEventValue(pane.name))}
                    </strong>{' '}
                    ({pane.role === 'lead' ? teammateRoleLabels.lead : teammateStateLabels[pane.status]})
                    {pane.currentTaskTitle ? ` — ${String(redactToolEventValue(pane.currentTaskTitle))}` : ''}
                    {pane.logLines.length > 0 && (
                      <pre className="agent-teams-v3-pane-log">{String(redactToolEventValue(pane.logLines.slice(-5).map((l) => l.line).join('\n')))}</pre>
                    )}
                  </article>
                ))}
                </div>
              </section>

              <section className="agent-teams-v3-panel" aria-labelledby="agent-teams-v3-challenges-title">
                <h4 id="agent-teams-v3-challenges-title" className="agent-teams-v3-section-title">
                  {t('teamsV3.challenges')} — {String(redactToolEventValue(selected.challengeSummary))}
                </h4>
                <ul className="agent-teams-v3-activity-list">
                {selected.challenges.map((c) => (
                  <li key={c.id} className="agent-teams-v3-activity-item">
                    <strong>{String(redactToolEventValue(c.challengerName))} → {String(redactToolEventValue(c.targetName))}</strong>
                    <span>{String(redactToolEventValue(c.taskTitle))}: {String(redactToolEventValue(c.body))}</span>
                    <span className="agent-teams-v3-activity-status">
                      {challengeStateLabels[c.status]}
                    </span>
                  </li>
                ))}
                </ul>
              </section>

              <section className="agent-teams-v3-panel" aria-labelledby="agent-teams-v3-activity-title">
                <h4 id="agent-teams-v3-activity-title" className="agent-teams-v3-section-title">
                  {t('teamsV2.activityLog')}
                </h4>
                <ul className="agent-teams-v3-activity-list">
                {selected.conversation.slice(-10).map((entry, i) => (
                  <li key={`${entry.at}-${i}`} className="agent-teams-v3-activity-item">
                    <time>
                      {new Date(entry.at).toLocaleString()}
                    </time>
                    <span className="agent-teams-v3-activity-kind">{conversationKindLabels[entry.kind]}</span>
                    <span><strong>{String(redactToolEventValue(entry.fromName))}:</strong> {String(redactToolEventValue(entry.body))}</span>
                  </li>
                ))}
                </ul>
              </section>

              <section className="agent-teams-v3-panel" aria-labelledby="agent-teams-v3-background-title">
                <h4 id="agent-teams-v3-background-title" className="agent-teams-v3-section-title">
                  {t('teamsV3.agentView')}
                </h4>
                <ul className="agent-teams-v3-activity-list">
                {selected.backgroundSessions.map((s) => (
                  <li key={s.sessionId} className="agent-teams-v3-activity-item">
                    <strong>{String(redactToolEventValue(s.sessionId))} → {String(redactToolEventValue(s.teamName))}</strong>
                    <span>({teamStatusLabels[s.status]}) — {t('teamsV3.wave')} {s.currentWave + 1}/{s.totalWaves}, {s.tasksDone}/{s.tasksTotal} task</span>
                  </li>
                ))}
                </ul>
              </section>
              <p className="agent-teams-v3-footer-note">
                {t('teamsV3.oneTeamPerSession')} {t('teamsV3.noSubTeams')}
              </p>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
