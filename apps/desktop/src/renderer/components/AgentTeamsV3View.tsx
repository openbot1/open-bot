import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { TeamV3Dashboard } from '@open-bot/core';
import { useLocale, useT } from '../i18n/useT';
import { REDACTED_RUN_REPLAY_VALUE, redactRunReplayValue } from './runReplayRedaction';
import './AgentTeamsV3View.css';

type DashboardRecord = Record<string, unknown>;

function isRecord(value: unknown): value is DashboardRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNonEmptyString(value: unknown): value is string {
  return isString(value) && value.trim().length > 0;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || isString(value);
}

function isFiniteNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNonNegativeNumber(value) && Number.isInteger(value);
}

function isOptionalNonNegativeNumber(value: unknown): boolean {
  return value === undefined || isFiniteNonNegativeNumber(value);
}

function isOptionalNonNegativeInteger(value: unknown): boolean {
  return value === undefined || isNonNegativeInteger(value);
}

function isStringArray(value: unknown, maximum = 500): value is string[] {
  return Array.isArray(value) && value.length <= maximum && value.every(isString);
}

const TEAM_STATUSES = new Set(['active', 'paused', 'completed', 'dissolved']);
const TEAMMATE_STATUSES = new Set(['idle', 'working', 'waiting', 'blocked', 'done', 'failed']);
const TEAM_ROLES = new Set(['lead', 'teammate']);
const LEAD_MODES = new Set(['delegate', 'implement']);
const WAVE_STATUSES = new Set(['pending', 'active', 'done']);
const CHALLENGE_STATUSES = new Set(['open', 'answered', 'resolved']);
const ACTIVITY_KINDS = new Set([
  'message', 'challenge', 'challenge-answer', 'challenge-resolved',
  'mode-switch', 'wave-advance', 'wave-blocked', 'file-override',
  'lifecycle', 'team-created', 'teammate-spawned',
]);

function isLeadBoardEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.name)
    && isString(value.role) && TEAM_ROLES.has(value.role)
    && isString(value.status) && TEAMMATE_STATUSES.has(value.status)
    && isOptionalString(value.specialty)
    && isOptionalString(value.currentTaskId)
    && isOptionalString(value.currentTaskTitle)
    && isOptionalNonNegativeInteger(value.currentWave)
    && isNonNegativeInteger(value.tasksDone)
    && isNonNegativeInteger(value.tasksFailed)
    && isNonNegativeInteger(value.unreadMessages)
    && isNonNegativeInteger(value.openChallenges)
    && isNonNegativeInteger(value.paneRow)
    && isNonNegativeInteger(value.paneCol);
}

function isTeamWave(value: unknown): boolean {
  if (!isRecord(value) || !isNonNegativeInteger(value.index)) return false;
  const taskIds = value.taskIds;
  const closedCount = value.closedCount;
  if (!isStringArray(taskIds, 500) || !isNonNegativeInteger(closedCount)) return false;
  return isString(value.status) && WAVE_STATUSES.has(value.status)
    && closedCount <= taskIds.length
    && typeof value.claimable === 'boolean'
    && isOptionalString(value.blockedBy);
}

function isPaneLogLine(value: unknown): boolean {
  return isRecord(value)
    && isFiniteNonNegativeNumber(value.at)
    && isString(value.line)
    && value.line.length <= 2_000;
}

function isTeammatePane(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.teammateId)
    && isNonEmptyString(value.name)
    && isString(value.role) && TEAM_ROLES.has(value.role)
    && isString(value.status) && TEAMMATE_STATUSES.has(value.status)
    && isOptionalString(value.currentTaskTitle)
    && isNonNegativeInteger(value.row)
    && isNonNegativeInteger(value.col)
    && Array.isArray(value.logLines)
    && value.logLines.length <= 200
    && value.logLines.every(isPaneLogLine)
    && typeof value.focused === 'boolean'
    && isFiniteNonNegativeNumber(value.updatedAt);
}

function isTeamChallenge(value: unknown, teamId: string): boolean {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.id)
    && value.teamId === teamId
    && isNonEmptyString(value.taskId)
    && isString(value.taskTitle)
    && isNonEmptyString(value.challengerId)
    && isString(value.challengerName)
    && isNonEmptyString(value.targetId)
    && isString(value.targetName)
    && isString(value.conclusion)
    && isString(value.body)
    && isString(value.status) && CHALLENGE_STATUSES.has(value.status)
    && isOptionalString(value.answer)
    && isOptionalString(value.answeredBy)
    && isOptionalString(value.resolution)
    && isOptionalString(value.resolvedBy)
    && isOptionalNonNegativeNumber(value.answeredAt)
    && isOptionalNonNegativeNumber(value.resolvedAt)
    && isFiniteNonNegativeNumber(value.createdAt)
    && isFiniteNonNegativeNumber(value.updatedAt);
}

function isConversationEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isFiniteNonNegativeNumber(value.at)
    && isString(value.kind) && ACTIVITY_KINDS.has(value.kind)
    && isString(value.fromName)
    && isOptionalString(value.fromId)
    && isOptionalString(value.taskId)
    && isString(value.body);
}

function isBackgroundSession(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const teammateCount = value.teammateCount;
  const workingCount = value.workingCount;
  const currentWave = value.currentWave;
  const totalWaves = value.totalWaves;
  const tasksDone = value.tasksDone;
  const tasksTotal = value.tasksTotal;
  return isNonEmptyString(value.sessionId)
    && isNonEmptyString(value.teamId)
    && isString(value.teamName)
    && isString(value.leadName)
    && isString(value.status) && TEAM_STATUSES.has(value.status)
    && isString(value.leadMode) && LEAD_MODES.has(value.leadMode)
    && isNonNegativeInteger(teammateCount)
    && isNonNegativeInteger(workingCount)
    && workingCount <= teammateCount
    && isNonNegativeInteger(currentWave)
    && isNonNegativeInteger(totalWaves)
    && currentWave <= totalWaves
    && isNonNegativeInteger(tasksDone)
    && isNonNegativeInteger(tasksTotal)
    && tasksDone <= tasksTotal
    && isFiniteNonNegativeNumber(value.createdAt)
    && isFiniteNonNegativeNumber(value.updatedAt);
}

function isFileHold(value: unknown): boolean {
  return isRecord(value)
    && isString(value.file)
    && isString(value.taskId)
    && isString(value.taskTitle)
    && isString(value.teammateId)
    && isString(value.teammateName);
}

function isCostEstimate(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const numericFields = [
    'teammates', 'tasks', 'messages', 'forks',
    'byTeammate', 'byTask', 'byMessage', 'byFork',
    'estimatedTokens', 'budget', 'usageRatio', 'baseTokens', 'multiplier',
  ];
  if (!numericFields.every((field) => isFiniteNonNegativeNumber(value[field]))) return false;
  const multiplier = value.multiplier;
  if (!isFiniteNonNegativeNumber(multiplier) || multiplier < 1) return false;
  if (!['ok', 'warn', 'over'].includes(String(value.level))) return false;
  if (!isStringArray(value.warnings, 100)) return false;
  return Array.isArray(value.perTeammateBreakdown)
    && value.perTeammateBreakdown.length <= 33
    && value.perTeammateBreakdown.every((item: unknown) => isRecord(item)
      && isNonNegativeInteger(item.teammates)
      && isFiniteNonNegativeNumber(item.estimatedTokens));
}

function isTeamDashboard(value: unknown): value is TeamV3Dashboard {
  if (!isRecord(value)
    || !isNonEmptyString(value.teamId)
    || !isNonEmptyString(value.teamName)
    || !isString(value.goal)
    || !isString(value.status) || !TEAM_STATUSES.has(value.status)
    || !isNonEmptyString(value.leadName)
    || !isString(value.leadMode) || !LEAD_MODES.has(value.leadMode)
    || !isOptionalString(value.leadWorkerId)
    || !isStringArray(value.primitives, 7)
    || value.primitives.length !== 7
    || !Array.isArray(value.leadBoard) || value.leadBoard.length > 33
    || !value.leadBoard.every(isLeadBoardEntry)
    || !Array.isArray(value.waves) || value.waves.length > 500
    || !value.waves.every(isTeamWave)
    || !isNonNegativeInteger(value.currentWaveIndex)
    || (value.currentWaveIndex as number) > (value.waves as unknown[]).length
    || !Array.isArray(value.panes) || value.panes.length > 32
    || !value.panes.every(isTeammatePane)
    || !isRecord(value.paneGrid)
    || !isNonNegativeInteger(value.paneGrid.rows) || value.paneGrid.rows > 32
    || !isNonNegativeInteger(value.paneGrid.cols) || value.paneGrid.cols > 32
    || !Array.isArray(value.challenges) || value.challenges.length > 200
    || !value.challenges.every((item: unknown) => isTeamChallenge(item, value.teamId as string))
    || !isString(value.challengeSummary)
    || !Array.isArray(value.conversation) || value.conversation.length > 500
    || !value.conversation.every(isConversationEntry)
    || !isCostEstimate(value.cost)
    || !isStringArray(value.sizeWarnings, 100)
    || !Array.isArray(value.backgroundSessions) || value.backgroundSessions.length > 1_000
    || !value.backgroundSessions.every(isBackgroundSession)
    || !Array.isArray(value.fileHolds) || value.fileHolds.length > 500
    || !value.fileHolds.every(isFileHold)
    || !isRecord(value.lifecycleCounts)
    || !isNonNegativeInteger(value.lifecycleCounts.open)
    || !isNonNegativeInteger(value.lifecycleCounts.inProgress)
    || !isNonNegativeInteger(value.lifecycleCounts.closed)
    || !isFiniteNonNegativeNumber(value.updatedAt)) return false;

  const board = value.leadBoard as unknown[];
  if (new Set(board.map((entry) => (entry as DashboardRecord).id)).size !== board.length) return false;
  const waves = value.waves as unknown[];
  if (waves.some((wave, index) => (wave as DashboardRecord).index !== index)) return false;
  const challenges = value.challenges as unknown[];
  if (new Set(challenges.map((item) => (item as DashboardRecord).id)).size !== challenges.length) return false;
  const panes = value.panes as unknown[];
  const paneGrid = value.paneGrid as DashboardRecord;
  const paneRows = paneGrid.rows as number;
  const paneCols = paneGrid.cols as number;
  const paneIds = new Set<string>();
  const paneCoordinates = new Set<string>();
  for (const entry of panes) {
    const pane = entry as DashboardRecord;
    const teammateId = pane.teammateId as string;
    const row = pane.row as number;
    const col = pane.col as number;
    const coordinate = row + ':' + col;
    if (paneIds.has(teammateId) || paneCoordinates.has(coordinate)) return false;
    paneIds.add(teammateId);
    paneCoordinates.add(coordinate);
    if (row >= paneRows || col >= paneCols) return false;
  }
  if (panes.length === 0) {
    if (paneRows !== 0 || paneCols !== 0) return false;
  } else if (paneRows < 1 || paneCols < 1) {
    return false;
  }
  const sessions = value.backgroundSessions as unknown[];
  if (new Set(sessions.map((entry) => (entry as DashboardRecord).sessionId)).size !== sessions.length) return false;
  return true;
}

function isValidTeamDashboardList(value: unknown): value is TeamV3Dashboard[] {
  if (!Array.isArray(value) || value.length > 1_000) return false;
  const seen = new Set<string>();
  return value.every((entry: unknown) => {
    if (!isTeamDashboard(entry)) return false;
    if (seen.has(entry.teamId)) return false;
    seen.add(entry.teamId);
    return true;
  });
}

function machineTimestamp(value: number | string): string | undefined {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function formatActivityTimestamp(locale: string, value: number | string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  } catch {
    return date.toLocaleString(locale);
  }
}

function displayTeamText(value: string): string {
  const safeValue = redactRunReplayValue(value);
  return typeof safeValue === 'string' ? safeValue : REDACTED_RUN_REPLAY_VALUE;
}

/**
 * Agent Teams v3 is a read-only operations view. All team/task mutations
 * remain owned by the existing tools and host IPC.
 */
async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T> {
  const api = (window.openBot ?? {}) as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') {
    throw new Error('Agent Teams v3 dashboard IPC is unavailable');
  }
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

interface Props {
  onBack: () => void;
}

export default function AgentTeamsV3View({ onBack }: Props) {
  const locale = useLocale();
  const t = useT();
  const tabsId = useId();
  const teamTabDomId = (index: number) => `${tabsId}-tab-${index}`;
  const teamPanelDomId = `${tabsId}-panel`;
  const statusLabel = (value: string, labels: Record<string, string>) => {
    const normalized = value.trim().toLowerCase();
    return labels[value] ?? labels[normalized] ?? value;
  };
  const teamStatusLabels: Record<string, string> = {
    active: t('teamsV3.teamActive'), running: t('teamsV3.teamActive'),
    paused: t('teamsV3.teamPaused'), completed: t('teamsV3.teamCompleted'),
    dissolved: t('teamsV3.teamDissolved'),
  };
  const teammateStatusLabels: Record<string, string> = {
    idle: t('teamsV3.teammateIdle'), working: t('teamsV3.teammateWorking'),
    running: t('teamsV3.teammateWorking'), waiting: t('teamsV3.teammateWaiting'),
    blocked: t('teamsV3.teammateBlocked'), done: t('teamsV3.teammateDone'),
    failed: t('teamsV3.teammateFailed'),
  };
  const waveStatusLabels: Record<string, string> = {
    pending: t('teamsV3.wavePending'), active: t('teamsV3.waveActive'), done: t('teamsV3.waveDone'),
  };
  const challengeStatusLabels: Record<string, string> = {
    open: t('teamsV3.challengeOpen'), answered: t('teamsV3.challengeAnswered'),
    resolved: t('teamsV3.challengeResolved'),
  };
  const activityKindLabels: Record<string, string> = {
    message: t('teamsV3.activityMessage'), challenge: t('teamsV3.activityChallenge'),
    'challenge-answer': t('teamsV3.activityChallengeAnswer'),
    'challenge-resolved': t('teamsV3.activityChallengeResolved'),
    'mode-switch': t('teamsV3.activityModeSwitch'),
    'wave-advance': t('teamsV3.activityWaveAdvance'),
    'wave-blocked': t('teamsV3.activityWaveBlocked'),
    'file-override': t('teamsV3.activityFileOverride'),
    lifecycle: t('teamsV3.activityLifecycle'), 'team-created': t('teamsV3.activityTeamCreated'),
    'teammate-spawned': t('teamsV3.activityTeammateSpawned'),
  };
  const [dashboards, setDashboards] = useState<TeamV3Dashboard[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const requestGeneration = useRef(0);
  const mountedRef = useRef(false);

  const selectTeam = (teamId: string) => {
    selectedIdRef.current = teamId;
    setSelectedId(teamId);
  };

  const load = useCallback(async () => {
    const requestId = ++requestGeneration.current;
    const isCurrent = () => mountedRef.current && requestGeneration.current === requestId;
    setLoading(true);
    setError(null);
    try {
      const list = await callOpenBot<TeamV3Dashboard[]>(
        'agent-teams-v3:dashboard',
        'agentTeamsV3Dashboard',
      );
      if (!isValidTeamDashboardList(list)) {
        throw new Error('Agent Teams v3 dashboard IPC returned an invalid snapshot');
      }
      if (!isCurrent()) return;
      const next = list;
      setDashboards(next);
      if (next.length > 0) {
        const nextId = next.some((dashboard) => dashboard.teamId === selectedIdRef.current)
          ? selectedIdRef.current
          : next[0].teamId;
        selectedIdRef.current = nextId;
        setSelectedId(nextId);
      } else {
        selectedIdRef.current = null;
        setSelectedId(null);
      }
    } catch {
      if (isCurrent()) setError(t('teamsV3.loadError'));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      requestGeneration.current += 1;
    };
  }, [load]);

  const selected = dashboards.find((dashboard) => dashboard.teamId === selectedId) ?? null;
  const selectedIndex = dashboards.findIndex((dashboard) => dashboard.teamId === selectedId);

  const handleTeamTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % dashboards.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + dashboards.length) % dashboards.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = dashboards.length - 1;
    else return;

    event.preventDefault();
    const next = dashboards[nextIndex];
    if (!next) return;
    selectTeam(next.teamId);
    document.getElementById(teamTabDomId(nextIndex))?.focus();
  };

  return (
    <main className="panel teams-v3-workspace" data-testid="teams-v3-workspace" aria-labelledby="teams-v3-title" aria-busy={loading}>
      <header className="teams-v3-header">
        <div className="teams-v3-heading">
          <p className="teams-v3-eyebrow">{t('teamsV3.workspaceEyebrow')}</p>
          <h2 id="teams-v3-title" className="teams-v3-title">{t('teamsV3.title')}</h2>
        </div>
        <div className="teams-v3-header-actions">
          <button type="button" className="btn secondary teams-v3-back" onClick={onBack}>
            {t('teamsV3.back')}
          </button>
          <button
            type="button"
            className="btn secondary teams-v3-refresh"
            onClick={() => void load()}
            disabled={loading}
            aria-busy={loading}
            data-testid="teams-v3-refresh"
          >
            {t('teamsV3.refresh')}
          </button>
        </div>
      </header>

      {loading && (
        <p className="teams-v3-feedback teams-v3-feedback--loading" role="status" aria-live="polite">
          {t('teamsV3.loading')}
        </p>
      )}
      {error && (
        <p className="teams-v3-feedback teams-v3-feedback--error" role="alert" data-testid="teams-v3-error">
          {error}
        </p>
      )}

      {!loading && !error && dashboards.length === 0 && (
        <section className="teams-v3-empty" data-testid="teams-v3-empty">
          <span className="teams-v3-empty-mark" aria-hidden="true">T3</span>
          <h3>{t('teamsV3.empty')}</h3>
          <p>{t('teamsV3.emptyDashboardHint')}</p>
          <p className="teams-v3-empty-note">
            {t('teamsV3.costWarning')} {t('teamsV3.oneTeamPerSession')} {t('teamsV3.noSubTeams')}
          </p>
        </section>
      )}

      {dashboards.length > 0 && (
        <>
          <nav className="teams-v3-team-tabs" role="tablist" aria-label={t('teamsV3.title')} data-testid="teams-v3-team-tabs">
            {dashboards.map((dashboard, index) => (
              <button
                key={dashboard.teamId}
                type="button"
                role="tab"
                id={teamTabDomId(index)}
                aria-controls={teamPanelDomId}
                aria-selected={dashboard.teamId === selectedId}
                tabIndex={dashboard.teamId === selectedId ? 0 : -1}
                className="teams-v3-team-tab"
                data-testid="teams-v3-team-tab"
                onClick={() => selectTeam(dashboard.teamId)}
                onKeyDown={(event) => handleTeamTabKeyDown(event, index)}
              >
                <span>{displayTeamText(dashboard.teamName)}</span>
                <span className="teams-v3-status" data-status={dashboard.status}>{statusLabel(dashboard.status, teamStatusLabels)}</span>
              </button>
            ))}
          </nav>

          {selected && (
            <section
              className="teams-v3-team-panel"
              id={teamPanelDomId}
              role="tabpanel"
              aria-labelledby={teamTabDomId(selectedIndex)}
              tabIndex={0}
              data-testid="teams-v3-team-panel"
            >
              <header className="teams-v3-team-heading">
                <div className="teams-v3-team-heading-copy">
                  <p className="teams-v3-eyebrow">{t('teamsV3.teammateStatus')}</p>
                  <h3>{displayTeamText(selected.teamName)}</h3>
                  <p className="teams-v3-goal">{displayTeamText(selected.goal)}</p>
                </div>
                <div className="teams-v3-lead-mode">
                  <span>{t('teamsV3.leadMode')}</span>
                  <strong>{selected.leadMode === 'delegate' ? t('teamsV3.delegateMode') : t('teamsV3.implementMode')}</strong>
                  <small>{t('teamsV3.switchModeHint')}</small>
                </div>
              </header>

              <div className="teams-v3-metrics" role="group" aria-label={t('teamsV3.costLinear')}>
                <article className="teams-v3-metric">
                  <span>{t('teamsV3.costTotal')}</span>
                  <strong>{selected.cost.estimatedTokens.toLocaleString(locale)}</strong>
                  <small>{t('teamsV3.costEstimate')} · {t('teamsV3.tokenUnit')}</small>
                </article>
                <article className="teams-v3-metric">
                  <span>{t('teamsV3.costLinear')}</span>
                  <strong>{selected.cost.multiplier.toLocaleString(locale)}x</strong>
                  <small>{t('teamsV3.oneTeamPerSession')}</small>
                </article>
                <article className="teams-v3-metric">
                  <span>{t('teamsV3.teammateStatus')}</span>
                  <strong>{selected.leadBoard.length}</strong>
                  <small>{t('teamsV3.panes')} · {selected.panes.length}</small>
                </article>
              </div>

              {(selected.cost.warnings.length > 0 || selected.sizeWarnings.length > 0) && (
                <aside className="teams-v3-warnings" aria-label={t('teamsV3.costWarning')}>
                  <strong>{t('teamsV3.costWarning')}</strong>
                  {[...selected.cost.warnings, ...selected.sizeWarnings].map((warning, index) => (
                    <p key={index}>{displayTeamText(warning)}</p>
                  ))}
                </aside>
              )}

              <section className="teams-v3-section" aria-labelledby="teams-v3-roster-title">
                <div className="teams-v3-section-heading">
                  <div>
                    <p className="teams-v3-eyebrow">{t('teamsV3.rosterEyebrow')}</p>
                    <h4 id="teams-v3-roster-title">{t('teamsV3.teammateStatus')}</h4>
                  </div>
                  <span className="teams-v3-count">{selected.leadBoard.length}</span>
                </div>
                <ul className="teams-v3-roster">
                  {selected.leadBoard.map((member) => (
                    <li className="teams-v3-member" key={member.id}>
                      <div className="teams-v3-member-heading">
                        <strong>{displayTeamText(member.name)}</strong>
                        <span className="teams-v3-status" data-status={member.role === 'lead' ? 'lead' : member.status}>
                          {member.role === 'lead' ? t('teamsV3.roleLead') : statusLabel(member.status, teammateStatusLabels)}
                        </span>
                      </div>
                      {member.currentTaskTitle && <p>{displayTeamText(member.currentTaskTitle)}</p>}
                      <div className="teams-v3-member-meta">
                        {selected.waves.length > 0 && member.currentWave !== undefined && <span>{t('teamsV3.wave')} {member.currentWave + 1}</span>}
                        {member.unreadMessages > 0 && <span>{member.unreadMessages} {t('teamsV2.unread')}</span>}
                        {member.openChallenges > 0 && <span>{member.openChallenges} {t('teamsV3.challenge')}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="teams-v3-section" aria-labelledby="teams-v3-waves-title">
                <div className="teams-v3-section-heading">
                  <div>
                    <p className="teams-v3-eyebrow">{selected.waves.length > 0 ? `${t('teamsV3.currentWave')} ${selected.currentWaveIndex + 1}/${selected.waves.length}` : t('teamsV3.waves')}</p>
                    <h4 id="teams-v3-waves-title">{t('teamsV3.waves')}</h4>
                  </div>
                  <span className="teams-v3-count">{selected.waves.length}</span>
                </div>
                {selected.waves.length > 0 ? (
                  <ol className="teams-v3-waves">
                  {selected.waves.map((wave) => {
                    const maximum = Math.max(wave.taskIds.length, 1);
                    const closed = Math.min(Math.max(wave.closedCount, 0), maximum);
                    const progress = Math.round((closed / maximum) * 100);
                    return (
                      <li className="teams-v3-wave" key={wave.index}>
                        <div className="teams-v3-wave-heading">
                          <strong>{t('teamsV3.wave')} {wave.index + 1}</strong>
                          <span className="teams-v3-status" data-status={wave.status}>{statusLabel(wave.status, waveStatusLabels)}</span>
                        </div>
                        <p>{closed}/{wave.taskIds.length} {t('teamsV3.lifecycle')} {t('teamsV3.closed')}</p>
                        <div className="teams-v3-progress" role="progressbar" aria-label={t('teamsV3.wave') + ' ' + (wave.index + 1)} aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={closed}>
                          <span style={{ width: progress + '%' }} />
                        </div>
                        <small className={wave.claimable ? 'teams-v3-wave-ready' : 'teams-v3-wave-blocked'}>
                          {wave.claimable ? t('teamsV3.waveReady') : t('teamsV3.waveBlocked')}
                        </small>
                      </li>
                    );
                  })}
                  </ol>
                ) : (
                  <p className="teams-v3-section-empty">{t('teamsV3.noWaves')}</p>
                )}
              </section>

              <section className="teams-v3-section" aria-labelledby="teams-v3-panes-title">
                <div className="teams-v3-section-heading">
                  <div>
                    <p className="teams-v3-eyebrow">{t('teamsV3.agentView')}</p>
                    <h4 id="teams-v3-panes-title">{t('teamsV3.panes')}</h4>
                  </div>
                  <span className="teams-v3-count">{selected.paneGrid.rows}x{selected.paneGrid.cols}</span>
                </div>
                <div className="teams-v3-panes">
                  {selected.panes.map((pane) => (
                    <article className="teams-v3-pane" key={pane.teammateId}>
                      <header className="teams-v3-pane-heading">
                        <div>
                          <strong>{displayTeamText(pane.name)}</strong>
                          <span>{pane.role === 'lead' ? t('teamsV3.roleLead') : `${t('teamsV3.roleTeammate')} · ${statusLabel(pane.status, teammateStatusLabels)}`}</span>
                        </div>
                        <span className="teams-v3-pane-coordinate">{pane.row},{pane.col}</span>
                      </header>
                      {pane.currentTaskTitle && <p className="teams-v3-pane-task">{displayTeamText(pane.currentTaskTitle)}</p>}
                      {pane.logLines.length > 0 ? (
                        <pre tabIndex={0} aria-label={displayTeamText(pane.name) + ' ' + t('teamsV3.panes') + ' log'}>
                          {pane.logLines.slice(-5).map((line) => displayTeamText(line.line)).join('\n')}
                        </pre>
                      ) : (
                        <p className="teams-v3-pane-empty">{t('teamsV3.emptyPaneLog')}</p>
                      )}
                    </article>
                  ))}
                </div>
              </section>

              <section className="teams-v3-section" aria-labelledby="teams-v3-challenges-title">
                <div className="teams-v3-section-heading">
                  <div>
                    <p className="teams-v3-eyebrow">{t('teamsV3.challenge')}</p>
                    <h4 id="teams-v3-challenges-title">{t('teamsV3.challenges')}</h4>
                  </div>
                  <span className="teams-v3-count">{selected.challenges.length}</span>
                </div>
                {selected.challenges.length > 0 ? (
                  <ul className="teams-v3-challenges">
                    {selected.challenges.map((challenge) => (
                      <li className="teams-v3-challenge" key={challenge.id}>
                        <div className="teams-v3-challenge-route">
                          <strong>{displayTeamText(challenge.challengerName)}</strong>
                          <span aria-hidden="true">→</span>
                          <strong>{displayTeamText(challenge.targetName)}</strong>
                          <span className="teams-v3-status" data-status={challenge.status}>{statusLabel(challenge.status, challengeStatusLabels)}</span>
                        </div>
                        <p className="teams-v3-challenge-task">{displayTeamText(challenge.taskTitle)}</p>
                        <p>{displayTeamText(challenge.body)}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="teams-v3-section-empty">{t('teamsV3.emptyChallenges')}</p>
                )}
              </section>

              <section className="teams-v3-section" aria-labelledby="teams-v3-activity-title">
                <div className="teams-v3-section-heading">
                  <div>
                    <h4 id="teams-v3-activity-title">{t('teamsV2.activityLog')}</h4>
                  </div>
                  <span className="teams-v3-count">{selected.conversation.length}</span>
                </div>
                {selected.conversation.length > 0 ? (
                  <ol className="teams-v3-activity">
                    {selected.conversation.slice(-10).map((entry, index) => (
                      <li className="teams-v3-activity-entry" key={String(entry.at) + '-' + index}>
                        <span className="teams-v3-activity-kind">{statusLabel(entry.kind, activityKindLabels)}</span>
                        <div className="teams-v3-activity-copy">
                          <div className="teams-v3-activity-meta">
                            <strong>{displayTeamText(entry.fromName)}</strong>
                            <time dateTime={machineTimestamp(entry.at)}>{formatActivityTimestamp(locale, entry.at)}</time>
                          </div>
                          <p>{displayTeamText(entry.body)}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="teams-v3-section-empty">{t('teamsV3.emptyActivity')}</p>
                )}
              </section>

              <section className="teams-v3-section" aria-labelledby="teams-v3-sessions-title">
                <div className="teams-v3-section-heading">
                  <div>
                    <p className="teams-v3-eyebrow">{t('teamsV3.agentView')}</p>
                    <h4 id="teams-v3-sessions-title">{t('teamsV3.agentView')}</h4>
                  </div>
                  <span className="teams-v3-count">{selected.backgroundSessions.length}</span>
                </div>
                {selected.backgroundSessions.length > 0 ? (
                  <ul className="teams-v3-sessions">
                    {selected.backgroundSessions.map((session) => {
                      const displaySessionId = redactRunReplayValue(session.sessionId, 'sessionId');
                      return (
                      <li className="teams-v3-session" key={session.sessionId}>
                        <strong>{displayTeamText(session.teamName)}</strong>
                        <span className="teams-v3-status" data-status={session.status}>{statusLabel(session.status, teamStatusLabels)}</span>
                        <small>{session.totalWaves > 0 ? `${t('teamsV3.wave')} ${session.currentWave + 1}/${session.totalWaves} · ` : `${t('teamsV3.noWaves')} · `}{session.tasksDone}/{session.tasksTotal} {t('teamsV3.tasks')}</small>
                        <code>{displaySessionId === REDACTED_RUN_REPLAY_VALUE ? t('teamsV3.sessionIdRedacted') : String(displaySessionId ?? '')}</code>
                      </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="teams-v3-section-empty">{t('teamsV3.emptySessions')}</p>
                )}
              </section>

              <p className="teams-v3-footer-note">
                {t('teamsV3.oneTeamPerSession')} {t('teamsV3.noSubTeams')}
              </p>
              <span className="teams-v3-current-index" hidden>{selectedIndex + 1}</span>
            </section>
          )}
        </>
      )}
    </main>
  );
}
