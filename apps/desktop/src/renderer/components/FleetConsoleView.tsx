import { useCallback, useEffect, useRef, useState } from 'react';
import './FleetConsoleView.css';
import type { KeyboardEvent, ReactNode } from 'react';
import type {
  BotQuotaView,
  FleetBotOverviewView,
  FleetConsoleOverviewView,
  FleetConsoleRoleView,
  FleetConsoleUserView,
} from '../types';
import { getLocale } from '../i18n';
import { useT } from '../i18n/useT';
// v1.03 (Team T6): overview + scheduling tabs live in their own files.
import FleetOverviewTab from './FleetOverviewTab';
import FleetScheduleTab from './FleetScheduleTab';
// v1.09 (Team T6): fleet v6 tab (scheduler + group quotas + health).
import FleetV6View from './FleetV6View';

/**
 * Fleet console v2 — one place for the whole fleet: per-bot status and
 * usage, the fleet-wide user directory (admin / operator / viewer),
 * and per-bot resource quotas with warnings.
 *
 * Data flows over IPC `fleet:console-*` and `fleet:quotas-*` (see
 * main.ts). Shapes live in ../types.ts (mirror of core
 * packages/core/src/fleet/console.ts and quotas.ts) — IPC only returns
 * plain JSON, never secrets. Services bind 127.0.0.1 only.
 */

/** Call a window.openBot method by IPC channel, falling back to camelCase. */
async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  if (mb >= 1) return `${mb.toFixed(0)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatUptime(ms: number | null): string {
  if (ms === null) return '—';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function stateLabel(t: (key: string, vars?: Record<string, string | number>) => string, state: string): string {
  if (state === 'running') return t('fleet.stateRunning');
  if (state === 'starting') return t('fleet.stateStarting');
  if (state === 'error') return t('fleet.stateError');
  return t('fleet.stateStopped');
}

function roleLabel(t: (key: string, vars?: Record<string, string | number>) => string, role: string): string {
  if (role === 'admin') return t('fleetConsole.roleAdmin');
  if (role === 'operator') return t('fleetConsole.roleOperator');
  return t('fleetConsole.roleViewer');
}

function resourceLabel(t: (key: string, vars?: Record<string, string | number>) => string, resource: string): string {
  if (resource === 'cpu') return t('fleet.cpu');
  if (resource === 'ram') return t('fleet.ram');
  return t('fleet.disk');
}

function usageBar(percent: number | null, label: string): ReactNode {
  if (percent === null) return null;
  const width = `${Math.min(100, Math.max(0, percent * 100)).toFixed(0)}%`;
  const level = percent >= 1 ? 'breach' : percent >= 0.8 ? 'warning' : 'normal';
  const value = Math.min(100, Math.max(0, Math.round(percent * 100)));
  return (
    <div className="fleet-console-usage-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="fleet-console-usage-fill" data-level={level} style={{ width }} />
    </div>
  );
}

type Tab = 'bots' | 'users' | 'quotas' | 'overview' | 'schedule' | 'v6' | 'audit';

const FLEET_TABS: Tab[] = ['bots', 'users', 'quotas', 'overview', 'schedule', 'v6', 'audit'];
const FLEET_TAB_LABELS: Record<Tab, string> = {
  bots: 'fleetConsole.tabBots',
  users: 'fleetConsole.tabUsers',
  quotas: 'fleetConsole.tabQuotas',
  overview: 'fleetConsole.tabOverview',
  schedule: 'fleetConsole.tabSchedule',
  v6: 'fleetConsole.tabV6',
  audit: 'fleetConsole.tabAudit',
};

type FleetAuditPhase = 'intent' | 'requested' | 'applied' | 'failed';

interface FleetAuditEventRecord {
  id: string;
  seq: number;
  at: number;
  actor: string;
  action: string;
  target: string;
  phase?: FleetAuditPhase;
  transactionId?: string;
}

interface FleetAuditEventView {
  id: string;
  seq: number;
  at: number;
  actor: string;
  action: string;
  target: string;
  phase?: FleetAuditPhase;
  transactionId?: string;
  unresolved: boolean;
}

interface FleetAuditVerificationView {
  ok: boolean;
  checked: number;
  badLine?: number;
}

interface Props {
  onBack: () => void;
}

const MB = 1024 ** 2;
const GB = 1024 ** 3;

function fleetOutcomeUnconfirmed(error: unknown): { matched: boolean; transactionId?: string } {
  const message = typeof error === 'string'
    ? error
    : error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
      ? error.message
      : '';
  const matched = /outcome is unconfirmed|outcome-unconfirmed|already applied; audit lock cleanup failed/i.test(message);
  const transactionId = message.match(/fleet-tx-[a-f0-9-]{16,80}/i)?.[0];
  return { matched, ...(transactionId ? { transactionId } : {}) };
}

export default function FleetConsoleView({ onBack }: Props) {
  const t = useT();
  const [tab, setTab] = useState<Tab>('bots');

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = FLEET_TABS.indexOf(tab);
    let nextIndex = currentIndex;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % FLEET_TABS.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + FLEET_TABS.length) % FLEET_TABS.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = FLEET_TABS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextTab = FLEET_TABS[nextIndex];
    setTab(nextTab);
    document.getElementById('fleet-console-tab-' + nextTab)?.focus();
  };
  const [overview, setOverview] = useState<FleetConsoleOverviewView | null>(null);
  const [users, setUsers] = useState<FleetConsoleUserView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mutationLockRef = useRef(false);
  const loadInFlightRef = useRef(false);
  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<string | null>(null);
  const [newUserId, setNewUserId] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<FleetConsoleRoleView>('viewer');
  const [quotaBotId, setQuotaBotId] = useState('');
  const [quotaCpu, setQuotaCpu] = useState('1');
  const [quotaRamMb, setQuotaRamMb] = useState('1024');
  const [quotaDiskGb, setQuotaDiskGb] = useState('10');
  const [quotaWarn, setQuotaWarn] = useState('80');
  const [quotaEnabled, setQuotaEnabled] = useState(true);
  const [auditEvents, setAuditEvents] = useState<FleetAuditEventView[] | null>(null);
  const [auditVerification, setAuditVerification] = useState<FleetAuditVerificationView | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditVerifying, setAuditVerifying] = useState(false);
  const [auditLoadError, setAuditLoadError] = useState<string | null>(null);
  const [auditVerifyError, setAuditVerifyError] = useState<string | null>(null);
  const auditLoadedRef = useRef(false);

  const load = useCallback(async (allowDuringMutation = false) => {
    if (loadInFlightRef.current || (mutationLockRef.current && !allowDuringMutation)) return;
    loadInFlightRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const [ov, us] = await Promise.all([
        callOpenBot<FleetConsoleOverviewView>('fleet:console-overview', 'getFleetConsoleOverview'),
        callOpenBot<FleetConsoleUserView[]>('fleet:console-users', 'listFleetConsoleUsers'),
      ]);
      if (!ov || !us) {
        setError(t('fleetConsole.loadError'));
        return;
      }
      setOverview(ov);
      setUsers(us);
    } catch {
      setError(t('fleetConsole.loadError'));
    } finally {
      loadInFlightRef.current = false;
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditEvents(null);
    setAuditVerification(null);
    setAuditLoadError(null);
    try {
      const records = await callOpenBot<FleetAuditEventRecord[]>('fleet:audit', 'listFleetAudit', {});
      if (!records) throw new Error('Fleet audit history unavailable');

      // The main-process IPC has already bounded history and projected only
      // phase/transactionId metadata. Raw audit detail never crosses IPC.
      const mapped = records.map((record): FleetAuditEventView => {
        const detailPhase = record.phase;
        const suffixPhase = record.action.match(/\.(requested|applied|failed)$/)?.[1] as FleetAuditPhase | undefined;
        const phase: FleetAuditPhase | undefined =
          detailPhase === 'intent' || detailPhase === 'requested' || detailPhase === 'applied' || detailPhase === 'failed'
            ? detailPhase
            : suffixPhase;
        const transactionId = typeof record.transactionId === 'string' && record.transactionId.length > 0
          ? record.transactionId
          : undefined;
        return {
          id: record.id,
          seq: record.seq,
          at: record.at,
          actor: record.actor,
          action: phase ? record.action.replace(/\.(requested|applied|failed)$/, '') : record.action,
          target: record.target,
          ...(phase ? { phase } : {}),
          ...(transactionId ? { transactionId } : {}),
          unresolved: false,
        };
      });
      const resolvedTransactions = new Set(
        mapped
          .filter((event) => event.transactionId && (event.phase === 'applied' || event.phase === 'failed'))
          .map((event) => event.transactionId as string),
      );
      setAuditEvents(
        mapped.map((event) => ({
          ...event,
          unresolved: (event.phase === 'intent' || event.phase === 'requested') && Boolean(event.transactionId) && !resolvedTransactions.has(event.transactionId as string),
        })).slice(-50).reverse(),
      );
    } catch {
      setAuditLoadError(t('fleetConsole.auditLoadError'));
    } finally {
      setAuditLoading(false);
    }
  }, [t]);

  const verifyAudit = useCallback(async () => {
    setAuditVerifying(true);
    setAuditVerification(null);
    setAuditVerifyError(null);
    try {
      const result = await callOpenBot<FleetAuditVerificationView>('fleet:audit-verify', 'verifyFleetAudit');
      if (!result) throw new Error('Fleet audit verification unavailable');
      setAuditVerification(result);
    } catch {
      setAuditVerifyError(t('fleetConsole.auditVerifyError'));
    } finally {
      setAuditVerifying(false);
    }
  }, [t]);

  const refreshAudit = useCallback(async () => {
    auditLoadedRef.current = true;
    await Promise.all([loadAudit(), verifyAudit()]);
  }, [loadAudit, verifyAudit]);

  useEffect(() => {
    if (tab === 'audit' && !auditLoadedRef.current) void refreshAudit();
  }, [tab, refreshAudit]);

  const bots = overview?.bots ?? [];
  const alerts = overview?.alerts ?? [];
  const quotas = overview?.quotas ?? [];
  const selectedQuotaBotId = quotaBotId || bots[0]?.workspaceId || '';
  const selectedQuota = quotas.find((q) => q.botId === selectedQuotaBotId);

  // Prefill the quota form from the selected bot's quota (or defaults).
  useEffect(() => {
    if (!selectedQuotaBotId) return;
    if (selectedQuota) {
      setQuotaCpu(String(selectedQuota.cpuCoresMax));
      setQuotaRamMb(String(Math.round(selectedQuota.ramBytesMax / MB)));
      setQuotaDiskGb(String(Math.round(selectedQuota.diskBytesMax / GB)));
      setQuotaWarn(String(Math.round(selectedQuota.warnPercent * 100)));
      setQuotaEnabled(selectedQuota.enabled);
    } else {
      setQuotaCpu('1');
      setQuotaRamMb('1024');
      setQuotaDiskGb('10');
      setQuotaWarn('80');
      setQuotaEnabled(true);
    }
  }, [selectedQuotaBotId, selectedQuota]);

  function beginMutation(): boolean {
    if (mutationLockRef.current || loadInFlightRef.current) return false;
    mutationLockRef.current = true;
    setBusy(true);
    return true;
  }

  function endMutation(): void {
    mutationLockRef.current = false;
    setBusy(false);
  }

  function reportMutationError(error: unknown): void {
    const outcome = fleetOutcomeUnconfirmed(error);
    if (outcome.matched) {
      setActionError(outcome.transactionId
        ? t('fleetConsole.outcomeUnconfirmed', { transactionId: outcome.transactionId })
        : t('fleetConsole.outcomeUnconfirmedNoId'));
      return;
    }
    setActionError(t('fleetConsole.actionError'));
  }

  async function handleAddUser() {
    if (!newUserId.trim() || !beginMutation()) return;
    setActionError(null);
    setNotice(null);
    try {
      const user = await callOpenBot<FleetConsoleUserView>('fleet:console-add-user', 'addFleetConsoleUser', {
        userId: newUserId.trim(),
        displayName: newDisplayName.trim() || undefined,
        role: newRole,
      });
      if (!user) throw new Error(t('fleetConsole.addUserError'));
      setUsers((prev) => [...prev, user].sort((a, b) => a.userId.localeCompare(b.userId)));
      setNewUserId('');
      setNewDisplayName('');
      setNewRole('viewer');
    } catch (error) {
      reportMutationError(error);
    } finally {
      endMutation();
    }
  }

  async function handleSetRole(userId: string, role: FleetConsoleRoleView) {
    if (!beginMutation()) return;
    setActionError(null);
    setNotice(null);
    try {
      const updated = await callOpenBot<FleetConsoleUserView>('fleet:console-set-role', 'setFleetConsoleRole', {
        userId,
        role,
      });
      if (!updated) throw new Error(t('fleetConsole.addUserError'));
      setUsers((prev) => prev.map((u) => (u.userId === userId ? updated : u)));
    } catch (error) {
      reportMutationError(error);
    } finally {
      endMutation();
    }
  }

  async function handleRemoveUser(userId: string) {
    if (!beginMutation()) return;
    setActionError(null);
    setNotice(null);
    try {
      const result = await callOpenBot<{ removed: boolean }>(
        'fleet:console-remove-user',
        'removeFleetConsoleUser',
        userId,
      );
      if (!result?.removed) throw new Error(t('fleetConsole.addUserError'));
      setUsers((prev) => prev.filter((u) => u.userId !== userId));
      setConfirmRemoveUserId(null);
    } catch (error) {
      reportMutationError(error);
    } finally {
      endMutation();
    }
  }

  async function handleSaveQuota() {
    if (!selectedQuotaBotId) return;
    setActionError(null);
    setNotice(null);
    const cpu = Number(quotaCpu);
    const ramMb = Number(quotaRamMb);
    const diskGb = Number(quotaDiskGb);
    const warn = Number(quotaWarn);
    if (!Number.isFinite(cpu) || cpu <= 0 || !Number.isFinite(ramMb) || ramMb <= 0 || !Number.isFinite(diskGb) || diskGb <= 0 || !Number.isFinite(warn) || warn <= 0 || warn >= 100) {
      setActionError(t('fleetConsole.quotaError'));
      return;
    }
    if (!beginMutation()) return;
    try {
      const saved = await callOpenBot<BotQuotaView>('fleet:quotas-set', 'setBotQuota', {
        botId: selectedQuotaBotId,
        cpuCoresMax: cpu,
        ramBytesMax: Math.round(ramMb * MB),
        diskBytesMax: Math.round(diskGb * GB),
        warnPercent: warn / 100,
        enabled: quotaEnabled,
      });
      if (!saved) throw new Error(t('fleetConsole.quotaError'));
      setNotice(t('fleetConsole.quotaSaved'));
      await load(true);
    } catch (error) {
      reportMutationError(error);
    } finally {
      endMutation();
    }
  }

  async function handleRemoveQuota(botId: string) {
    if (!beginMutation()) return;
    setActionError(null);
    setNotice(null);
    try {
      const removed = await callOpenBot<{ removed: boolean }>('fleet:quotas-remove', 'removeBotQuota', botId);
      if (!removed?.removed) throw new Error(t('fleetConsole.actionError'));
      setNotice(t('fleetConsole.quotaRemoved'));
      await load(true);
    } catch (error) {
      reportMutationError(error);
    } finally {
      endMutation();
    }
  }

  function botName(botId: string): string {
    return bots.find((b) => b.workspaceId === botId)?.name ?? botId;
  }

  return (
    <main className="fleet-console-workspace">
      <header className="fleet-console-header">
        <div className="fleet-console-heading">
          <p className="fleet-console-eyebrow">{t('fleetConsole.subtitle')}</p>
          <h2 className="fleet-console-title">{t('fleetConsole.title')}</h2>
        </div>
        <div className="fleet-console-header-actions">
          <button type="button" className="fleet-console-button" onClick={onBack} disabled={busy}>
            {t('fleet.back')}
          </button>
          <button type="button" className="fleet-console-button fleet-console-button--primary" onClick={() => void load()} disabled={loading || busy}>
            {t('fleet.refresh')}
          </button>
        </div>
      </header>

      <nav className="fleet-console-tabs" role="tablist" aria-label={t('fleetConsole.title')} aria-orientation="horizontal">
        {FLEET_TABS.map((item) => (
          <button
            key={item}
            id={'fleet-console-tab-' + item}
            className={tab === item ? 'fleet-console-tab fleet-console-tab--active' : 'fleet-console-tab'}
            type="button"
            role="tab"
            aria-selected={tab === item}
            aria-controls="fleet-console-tab-panel"
            tabIndex={tab === item ? 0 : -1}
            onClick={() => setTab(item)}
            onKeyDown={handleTabKeyDown}
          >
            {t(FLEET_TAB_LABELS[item])}
            {item === 'quotas' && alerts.length > 0 ? ` (${alerts.length})` : ''}
          </button>
        ))}
      </nav>

      <section
        id="fleet-console-tab-panel"
        className="fleet-console-tab-panel"
        role="tabpanel"
        aria-labelledby={'fleet-console-tab-' + tab}
        tabIndex={0}
      >
      {loading && tab !== 'audit' && <p className="fleet-console-state" role="status">{t('marketplace.loading')}</p>}
      {error && tab !== 'audit' && <p className="fleet-console-state fleet-console-state--error" role="alert">{error}</p>}
      {notice && <p className="fleet-console-state fleet-console-state--success" role="status">{notice}</p>}
      {actionError && <p className="fleet-console-state fleet-console-state--error" role="alert">{actionError}</p>}

      {!loading && !error && tab === 'bots' && (
        <section className="fleet-console-bot-grid" aria-label={t('fleetConsole.tabBots')}>
          {bots.length === 0 && <p className="fleet-console-empty">{t('fleetConsole.noBots')}</p>}
          {bots.map((bot: FleetBotOverviewView) => (
            <article key={bot.workspaceId} className="fleet-console-card fleet-console-bot-card">
              <div className="fleet-console-bot-card-head">
                <strong className="fleet-console-card-title">{bot.name}</strong>
                <span className="fleet-console-status" data-status={bot.state}>
                  {stateLabel(t, bot.state)}
                </span>
              </div>
              <div className="fleet-console-meta">
                {t('fleet.uptime')}: {formatUptime(bot.uptimeMs)} · {t('fleet.osUser')}: {bot.osUser} · {t('fleet.cpu')}: {bot.cpuCores} · {t('fleet.members')}: {bot.members.length}
              </div>
              <div className="fleet-console-resource-block">
                <div>
                  {t('fleet.ram')}:{' '}
                  {bot.ramUsedBytes === null
                    ? t('fleetConsole.unmeasured')
                    : t('fleetConsole.usedOf', { used: formatBytes(bot.ramUsedBytes), limit: formatBytes(bot.ramBytes) })}
                </div>
                {usageBar(bot.ramUsedPercent, t('fleet.ram'))}
              </div>
              <div className="fleet-console-resource-block">
                <div>
                  {t('fleet.disk')}:{' '}
                  {bot.diskUsedBytes === null
                    ? t('fleetConsole.unmeasured')
                    : t('fleetConsole.usedOf', { used: formatBytes(bot.diskUsedBytes), limit: formatBytes(bot.diskBytes) })}
                </div>
                {usageBar(bot.diskUsedPercent, t('fleet.disk'))}
              </div>
            </article>
          ))}
        </section>
      )}

      {!loading && !error && tab === 'users' && (
        <section className="fleet-console-users">
          {users.length === 0 && <p>{t('fleetConsole.noUsers')}</p>}
          {users.map((user) => (
            <article key={user.userId} className="fleet-console-card fleet-console-user-card">
              <div className="fleet-console-user-card-head">
                <div>
                  <strong>{user.displayName}</strong>{' '}
                  <span className="fleet-console-id">({user.userId})</span>
                </div>
                <div className="fleet-console-user-actions">
                  <label>
                    {t('fleetConsole.role')}{' '}
                    <select
                      value={user.role}
                      disabled={busy}
                      onChange={(e) => void handleSetRole(user.userId, e.target.value as FleetConsoleRoleView)}
                    >
                      <option value="admin">{t('fleetConsole.roleAdmin')}</option>
                      <option value="operator">{t('fleetConsole.roleOperator')}</option>
                      <option value="viewer">{t('fleetConsole.roleViewer')}</option>
                    </select>
                  </label>
                  {confirmRemoveUserId === user.userId ? (
                    <>
                      <button type="button" className="fleet-console-button fleet-console-button--danger" disabled={busy} onClick={() => void handleRemoveUser(user.userId)}>
                        {t('fleet.remove')}
                      </button>
                      <button type="button" className="fleet-console-button" onClick={() => setConfirmRemoveUserId(null)} disabled={busy}>
                        {t('fleet.cancel')}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="fleet-console-button" disabled={busy} onClick={() => setConfirmRemoveUserId(user.userId)}>
                      {t('fleet.remove')}
                    </button>
                  )}
                </div>
              </div>
              <div className="fleet-console-meta fleet-console-user-workspaces">
                {t('fleetConsole.workspaces')}: {user.workspaceIds.length > 0 ? user.workspaceIds.join(', ') : '—'}
              </div>
            </article>
          ))}
          <div className="fleet-console-card fleet-console-add-user">
            <strong>{t('fleetConsole.addUser')}</strong>
            <div className="fleet-console-form-row fleet-console-add-user-row">
              <input
                type="text"
                aria-label={t('fleetConsole.userIdPlaceholder')}
                value={newUserId}
                onChange={(e) => setNewUserId(e.target.value)}
                placeholder={t('fleetConsole.userIdPlaceholder')}
                disabled={busy}
              />
              <input
                type="text"
                aria-label={t('fleetConsole.displayNamePlaceholder')}
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder={t('fleetConsole.displayNamePlaceholder')}
                disabled={busy}
              />
              <select aria-label={t('fleetConsole.role')} value={newRole} disabled={busy} onChange={(e) => setNewRole(e.target.value as FleetConsoleRoleView)}>
                <option value="admin">{t('fleetConsole.roleAdmin')}</option>
                <option value="operator">{t('fleetConsole.roleOperator')}</option>
                <option value="viewer">{t('fleetConsole.roleViewer')}</option>
              </select>
              <button type="button" className="fleet-console-button fleet-console-button--primary" disabled={busy || !newUserId.trim()} onClick={() => void handleAddUser()}>
                {t('fleetConsole.addUser')}
              </button>
            </div>
          </div>
        </section>
      )}

      {!loading && !error && tab === 'quotas' && (
        <section className="fleet-console-quotas">
          <h3 className="fleet-console-section-title">{t('fleetConsole.alerts')}</h3>
          {alerts.length === 0 && <p className="fleet-console-empty">{t('fleetConsole.noAlerts')}</p>}
          {alerts.map((alert, i) => (
            <p key={`${alert.botId}:${alert.resource}:${i}`} className="fleet-console-alert" data-level={alert.level}>
              <strong>{botName(alert.botId)}</strong> · {resourceLabel(t, alert.resource)} ·{' '}
              {alert.level === 'breach' ? t('fleetConsole.alertBreach') : t('fleetConsole.alertWarning')} ·{' '}
              {t('fleetConsole.usedOf', { used: formatBytes(alert.used), limit: formatBytes(alert.limit) })} (
              {Math.round(alert.percent * 100)}%)
            </p>
          ))}

          <h3 className="fleet-console-section-title">{t('fleetConsole.tabQuotas')}</h3>
          {bots.length === 0 && <p>{t('fleetConsole.noBots')}</p>}
          {bots.length > 0 && (
            <div className="fleet-console-card fleet-console-quota-card">
              <div className="fleet-console-form-row">
                <label>
                  {t('fleetConsole.selectBot')}{' '}
                  <select value={selectedQuotaBotId} onChange={(e) => setQuotaBotId(e.target.value)} disabled={busy}>
                    {bots.map((bot) => (
                      <option key={bot.workspaceId} value={bot.workspaceId}>
                        {bot.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input type="checkbox" checked={quotaEnabled} onChange={(e) => setQuotaEnabled(e.target.checked)} disabled={busy} />{' '}
                  {t('fleetConsole.quotaEnabled')}
                </label>
              </div>
              <div className="fleet-console-form-row fleet-console-quota-inputs">
                <label>
                  {t('fleetConsole.quotaCpu')}{' '}
                  <input className="fleet-console-input--cpu" value={quotaCpu} onChange={(e) => setQuotaCpu(e.target.value)} disabled={busy} />
                </label>
                <label>
                  {t('fleetConsole.quotaRam')}{' '}
                  <input className="fleet-console-input--ram" value={quotaRamMb} onChange={(e) => setQuotaRamMb(e.target.value)} disabled={busy} />
                </label>
                <label>
                  {t('fleetConsole.quotaDisk')}{' '}
                  <input className="fleet-console-input--disk" value={quotaDiskGb} onChange={(e) => setQuotaDiskGb(e.target.value)} disabled={busy} />
                </label>
                <label>
                  {t('fleetConsole.quotaWarn')}{' '}
                  <input className="fleet-console-input--warning" value={quotaWarn} onChange={(e) => setQuotaWarn(e.target.value)} disabled={busy} />
                </label>
              </div>
              <div className="fleet-console-form-row fleet-console-quota-actions">
                <button type="button" className="fleet-console-button fleet-console-button--primary" disabled={busy || !selectedQuotaBotId} onClick={() => void handleSaveQuota()}>
                  {t('fleetConsole.saveQuota')}
                </button>
                {selectedQuota && (
                  <button type="button" className="fleet-console-button fleet-console-button--danger" disabled={busy} onClick={() => void handleRemoveQuota(selectedQuota.botId)}>
                    {t('fleetConsole.removeQuota')}
                  </button>
                )}
              </div>
              {quotas.length > 0 && (
                <div className="fleet-console-quota-summary">
                  {quotas.map((q) => (
                    <div key={q.botId} className="fleet-console-meta fleet-console-quota-summary-row">
                      {t('fleetConsole.quotaFor', { name: botName(q.botId) })}: {q.cpuCoresMax} CPU ·{' '}
                      {formatBytes(q.ramBytesMax)} RAM · {formatBytes(q.diskBytesMax)} {t('fleet.disk')} ·{' '}
                      {t('fleetConsole.quotaWarn')} {Math.round(q.warnPercent * 100)}% ·{' '}
                      {q.enabled ? t('pluginMarketplace.enabled') : t('plugin.disabled')}
                    </div>
                  ))}
                </div>
              )}
              {quotas.length === 0 && <p className="fleet-console-empty">{t('fleetConsole.noQuotas')}</p>}
            </div>
          )}
        </section>
      )}

      {tab === 'audit' && (
        <section className="fleet-console-users" aria-label={t('fleetConsole.tabAudit')}>
          <div className="fleet-console-card">
            <div className="fleet-console-bot-card-head">
              <div>
                <h3 className="fleet-console-section-title">{t('fleetConsole.auditTitle')}</h3>
                <p className="fleet-console-meta">{t('fleetConsole.auditSubtitle')}</p>
                <p className="fleet-console-meta">{t('fleetConsole.auditDisclaimer')}</p>
              </div>
              <div className="fleet-console-user-actions">
                <button type="button" className="fleet-console-button" onClick={() => void loadAudit()} disabled={auditLoading || auditVerifying}>{t('fleetConsole.auditRefresh')}</button>
                <button type="button" className="fleet-console-button fleet-console-button--primary" onClick={() => void verifyAudit()} disabled={auditLoading || auditVerifying}>{t('fleetConsole.auditVerify')}</button>
              </div>
            </div>
            {auditEvents && auditEvents.some((event) => event.unresolved) && (
              <p className="fleet-console-state fleet-console-state--error" role="alert">
                {t('fleetConsole.auditUnresolvedSummary', { count: auditEvents.filter((event) => event.unresolved).length })}
              </p>
            )}
            {auditVerification && (
              <p className="fleet-console-meta" role={auditVerification.ok ? 'status' : 'alert'}>
                {auditVerification.ok ? t('fleetConsole.auditVerified') : t('fleetConsole.auditInvalid')}
                {' · '}{t('fleetConsole.auditChecked', { count: auditVerification.checked })}
                {auditVerification.badLine !== undefined ? ` · ${t('fleetConsole.auditBadLine', { line: auditVerification.badLine })}` : ''}
              </p>
            )}
            {auditLoadError && <p className="fleet-console-state fleet-console-state--error" role="alert">{auditLoadError}</p>}
            {auditVerifyError && <p className="fleet-console-state fleet-console-state--error" role="alert">{auditVerifyError}</p>}
            {auditLoading && <p className="fleet-console-state" role="status">{t('marketplace.loading')}</p>}
            {!auditLoading && auditEvents?.length === 0 && <p className="fleet-console-empty">{t('fleetConsole.noAuditEvents')}</p>}
            {!auditLoading && auditEvents && auditEvents.length > 0 && (
              <div className="fleet-console-users">
                {auditEvents.map((event) => (
                  <article key={event.id} className="fleet-console-card fleet-console-audit-event">
                    <div className="fleet-console-audit-event-head">
                      <div className="fleet-console-audit-event-title">
                        <strong>{event.action.split('.').map((part) => part.replace(/-/g, ' ')).join(' · ')}</strong>
                        {event.phase && (
                          <span
                            className="fleet-console-audit-phase"
                            data-phase={event.unresolved ? 'unresolved' : event.phase}
                            aria-label={event.unresolved
                              ? t('fleetConsole.auditPhaseUnresolved')
                              : event.phase === 'intent'
                                ? t('fleetConsole.auditPhaseIntent')
                                : event.phase === 'requested'
                                  ? t('fleetConsole.auditPhaseRequested')
                                  : event.phase === 'applied'
                                  ? t('fleetConsole.auditPhaseApplied')
                                  : t('fleetConsole.auditPhaseFailed')}
                          >
                            {event.unresolved
                              ? t('fleetConsole.auditPhaseUnresolved')
                              : event.phase === 'intent'
                                ? t('fleetConsole.auditPhaseIntent')
                                : event.phase === 'requested'
                                  ? t('fleetConsole.auditPhaseRequested')
                                  : event.phase === 'applied'
                                    ? t('fleetConsole.auditPhaseApplied')
                                    : t('fleetConsole.auditPhaseFailed')}
                          </span>
                        )}
                      </div>
                      <time className="fleet-console-meta">{new Date(event.at).toLocaleString(getLocale())}</time>
                    </div>
                    <div className="fleet-console-meta">{t('fleetConsole.auditTarget')}: {event.target}</div>
                    <div className="fleet-console-meta">{t('fleetConsole.auditActor')}: {event.actor} · #{event.seq}</div>
                    {event.transactionId && (
                      <div className="fleet-console-meta">{t('fleetConsole.auditTransaction')}: <code>{event.transactionId}</code></div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {!loading && !error && tab === 'overview' && <FleetOverviewTab />}

      {!loading && !error && tab === 'schedule' && <FleetScheduleTab />}

      {!loading && !error && tab === 'v6' && <FleetV6View />}
      </section>
    </main>
  );
}
