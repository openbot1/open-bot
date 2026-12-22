import { useCallback, useEffect, useRef, useState } from 'react';
import type { BotConfigLike, ComputerPlanView, ComputerQueueView, ComputerStatusView, ComputersProbeView, GuestAgentHealthView } from '../types';
import { useT } from '../i18n/useT';
import ComputerHostSummary from './ComputerHostSummary';
import './ComputersView.css';

/**
 * One computer per bot (Team B, platform wave) — screen showing the
 * probed machine, how resources are split per bot, and the status of
 * each bot-computer (running/paused, allocated CPU/RAM/disk + measured
 * disk in use).
 *
 * Data flows over IPC `computers:*` (see main.ts). Shapes live in
 * ../types.ts (mirror of core packages/core/src/compute/types.ts) —
 * IPC only returns plain JSON, never secrets.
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

function levelLabel(t: (key: string, vars?: Record<string, string | number>) => string, level: string): string {
  if (level === 'vm') return t('computers.levelVm');
  if (level === 'container') return t('computers.levelContainer');
  return t('computers.levelBox');
}

function stateLabel(t: (key: string, vars?: Record<string, string | number>) => string, state: string): string {
  if (state === 'running') return t('computers.stateRunning');
  if (state === 'paused') return t('computers.statePaused');
  if (state === 'error') return t('computers.stateError');
  return t('computers.stateStopped');
}

/** Guest health label (v0.90c): ok / missing / unhealthy / unknown. */
function guestHealthLabel(
  t: (key: string, vars?: Record<string, string | number>) => string,
  health: GuestAgentHealthView | undefined,
): string {
  if (!health) return t('computers.guestUnknown');
  if (health.status === 'ok') return t('computers.guestOk');
  if (health.status === 'missing') return t('computers.guestMissing');
  if (health.status === 'unhealthy') return t('computers.guestUnhealthy');
  return t('computers.guestUnknown');
}

/**
 * v0.90c: live refresh — list every 5s, probe every 30s (the main
 * process caches the probe for 30s, so the probe poll is cheap).
 */
const COMPUTERS_POLL_MS = 5000;
const PROBE_POLL_MS = 30000;

/** Same JSON string => same data: skip the state update (no useless re-render). */
function sameJson(prev: unknown, next: unknown): boolean {
  return JSON.stringify(prev) === JSON.stringify(next);
}

interface Props {
  bots: BotConfigLike[];
  onBack: () => void;
}

export default function ComputersView({ bots, onBack }: Props) {
  const t = useT();
  const [probe, setProbe] = useState<ComputersProbeView | null>(null);
  const [probeStale, setProbeStale] = useState(false);
  const [probeLoading, setProbeLoading] = useState(true);
  const [plan, setPlan] = useState<ComputerPlanView | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [computers, setComputers] = useState<ComputerStatusView[]>([]);
  const [computersLoading, setComputersLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [vmImageInputs, setVmImageInputs] = useState<Record<string, string>>({});
  const [shedMessage, setShedMessage] = useState<string | null>(null);
  // v0.90c: scheduler queue + auto-shed opt-in + priority drafts.
  const [queue, setQueue] = useState<ComputerQueueView | null>(null);
  const [priorityInputs, setPriorityInputs] = useState<Record<string, string>>({});
  // Guards overlapping polls (a slow IPC reply must not pile up).
  const listInFlight = useRef(false);
  const probeInFlight = useRef(false);

  const botName = useCallback(
    (botId: string): string => bots.find((b) => b.id === botId)?.name ?? botId,
    [bots],
  );

  const loadProbe = useCallback(async (quiet = false) => {
    // Check the guard before setting UI state: a manual click that overlaps
    // a quiet poll must not leave a spinner that the quiet poll will not clear.
    if (probeInFlight.current) return;
    if (!quiet) setProbeLoading(true);
    probeInFlight.current = true;
    setError(null);
    try {
      const data = await callOpenBot<ComputersProbeView>('computers:probe', 'probeComputers');
      if (data) {
        setProbe((prev) => (sameJson(prev, data) ? prev : data));
        setProbeStale(false);
      } else {
        setProbeStale(true);
        if (!quiet) setError(t('computers.loadError'));
      }
    } catch (err) {
      setProbeStale(true);
      if (!quiet) setError((err as Error).message || t('computers.loadError'));
    } finally {
      probeInFlight.current = false;
      if (!quiet) setProbeLoading(false);
    }
  }, [t]);

  const loadComputers = useCallback(async (quiet = false) => {
    if (listInFlight.current) return;
    if (!quiet) setComputersLoading(true);
    listInFlight.current = true;
    try {
      const list = await callOpenBot<ComputerStatusView[]>('computers:list', 'listComputers');
      if (list) setComputers((prev) => (sameJson(prev, list) ? prev : list));
    } catch (err) {
      if (!quiet) setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      listInFlight.current = false;
      if (!quiet) setComputersLoading(false);
    }
  }, [t]);

  const loadQueue = useCallback(async () => {
    try {
      const data = await callOpenBot<ComputerQueueView>('computers:queue', 'getComputerQueue');
      if (data) setQueue((prev) => (sameJson(prev, data) ? prev : data));
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    }
  }, [t]);

  useEffect(() => {
    void loadProbe();
    void loadComputers();
    void loadQueue();
    // Live refresh while this screen is open: list every 5s (the
    // main process also runs the scheduler tick on each list call),
    // probe every 30s for the host-busy banner. Polling pauses while
    // the tab is hidden and resumes (with an immediate refresh) when
    // it becomes visible again. Intervals are cleared on unmount.
    const listTimer = setInterval(() => {
      if (document.hidden) return;
      void loadComputers(true);
      void loadQueue();
    }, COMPUTERS_POLL_MS);
    const probeTimer = setInterval(() => {
      if (document.hidden) return;
      void loadProbe(true);
    }, PROBE_POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) {
        void loadComputers(true);
        void loadProbe(true);
        void loadQueue();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(listTimer);
      clearInterval(probeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadProbe, loadComputers, loadQueue]);

  const botsWithoutComputers = bots.filter((b) => !computers.some((c) => c.computer.botId === b.id));

  async function handlePlan() {
    if (botsWithoutComputers.length === 0) return;
    setPlanLoading(true);
    setActionError(null);
    try {
      const data = await callOpenBot<ComputerPlanView>('computers:plan', 'planComputers', {
        botIds: botsWithoutComputers.map((b) => b.id),
      });
      if (data) setPlan(data);
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setPlanLoading(false);
    }
  }

  async function handleCreate() {
    if (botsWithoutComputers.length === 0) return;
    setBusyAction('create');
    setActionError(null);
    try {
      const list = await callOpenBot<ComputerStatusView[]>('computers:create', 'createComputers', {
        botIds: botsWithoutComputers.map((b) => b.id),
      });
      if (list) {
        setComputers(list);
        setPlan(null);
      }
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleComputerAction(botId: string, action: 'start' | 'pause' | 'resume' | 'stop') {
    setBusyAction(`${action}:${botId}`);
    setActionError(null);
    try {
      const channel = `computers:${action}` as const;
      const camel =
        action === 'start'
          ? 'startComputer'
          : action === 'pause'
            ? 'pauseComputer'
            : action === 'resume'
              ? 'resumeComputer'
              : 'stopComputer';
      const updated = await callOpenBot<ComputerStatusView>(channel, camel, botId);
      if (updated) {
        setComputers((prev) =>
          prev.map((c) => (c.computer.botId === botId ? updated : c)),
        );
      }
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetVmNetwork(botId: string, network: 'none' | 'nat') {
    setBusyAction(`network:${botId}`);
    setActionError(null);
    try {
      const updated = await callOpenBot<ComputerStatusView>('computers:set-vm-network', 'setComputerVmNetwork', {
        botId,
        network,
      });
      if (updated) {
        setComputers((prev) =>
          prev.map((c) => (c.computer.botId === botId ? updated : c)),
        );
      }
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetVmImage(botId: string) {
    const imagePath = (vmImageInputs[botId] ?? '').trim();
    if (!imagePath) return;
    setBusyAction(`image:${botId}`);
    setActionError(null);
    try {
      const updated = await callOpenBot<ComputerStatusView>('computers:set-vm-image', 'setComputerVmImage', {
        botId,
        imagePath,
      });
      if (updated) {
        setComputers((prev) =>
          prev.map((c) => (c.computer.botId === botId ? updated : c)),
        );
      }
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShed() {
    setBusyAction('shed');
    setActionError(null);
    setShedMessage(null);
    try {
      const result = await callOpenBot<{ paused: string[] }>('computers:shed', 'shedComputers');
      if (result) {
        setShedMessage(t('computers.shedDone', { count: result.paused.length }));
        await loadComputers();
      }
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetPriority(botId: string) {
    const raw = (priorityInputs[botId] ?? '').trim();
    const priority = Number(raw);
    if (raw === '' || !Number.isFinite(priority) || Math.floor(priority) !== priority || priority < 0 || priority > 100) {
      setActionError(t('computers.priorityInvalid'));
      return;
    }
    setBusyAction(`priority:${botId}`);
    setActionError(null);
    try {
      const data = await callOpenBot<ComputerQueueView>('computers:set-priority', 'setComputerPriority', {
        botId,
        priority,
      });
      if (data) setQueue(data);
      await loadComputers(true);
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetAutoShed(enabled: boolean) {
    setBusyAction('auto-shed');
    setActionError(null);
    try {
      const data = await callOpenBot<ComputerQueueView>('computers:set-auto-shed', 'setComputerAutoShed', {
        enabled,
      });
      if (data) setQueue(data);
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCheckGuest(botId: string) {
    setBusyAction(`guest:${botId}`);
    setActionError(null);
    try {
      const health = await callOpenBot<GuestAgentHealthView>('computers:guest-health', 'checkComputerGuestHealth', botId);
      if (health) {
        setComputers((prev) =>
          prev.map((c) =>
            c.computer.botId === botId ? { ...c, guestAgentHealth: health } : c,
          ),
        );
      }
    } catch (err) {
      setActionError((err as Error).message || t('computers.actionError'));
    } finally {
      setBusyAction(null);
    }
  }

  const profile = probe?.profile ?? null;
  const busy = probe?.busy || plan?.busy || false;

  return (
    <main className="computers-view" data-testid="computers-workspace">
      <header className="computers-view__hero">
        <div className="computers-view__title-block">
          <h1>{t('computers.title')}</h1>
          <p className="computers-view__intro">{t('computers.intro')}</p>
          <p className="computers-view__live-note">
            <span aria-hidden="true" />
            {t('computers.liveNote')}
          </p>
        </div>
        <button type="button" className="btn secondary computers-view__back" onClick={onBack}>
          {t('computers.back')}
        </button>
      </header>

      {(error || actionError || shedMessage || busy) && (
        <div className="computers-view__alerts" aria-label={t('computers.title')}>
          {error && (
            <div className="computers-view__alert computers-view__alert--error" role="alert">
              <span>{error}</span>
              <button type="button" className="btn secondary" onClick={() => void loadProbe()}>
                {t('computers.retry')}
              </button>
            </div>
          )}
          {actionError && (
            <p className="computers-view__alert computers-view__alert--error" role="alert">{actionError}</p>
          )}
          {shedMessage && (
            <p className="computers-view__alert computers-view__alert--success" role="status" aria-live="polite">
              {shedMessage}
            </p>
          )}
          {busy && (
            <div className="computers-view__alert computers-view__alert--busy" role="status" aria-live="polite">
              <span>{t('computers.busy')}</span>
              <button type="button" className="btn danger" onClick={() => void handleShed()} disabled={busyAction === 'shed'}>
                {busyAction === 'shed' ? t('computers.shedding') : t('computers.shedButton')}
              </button>
            </div>
          )}
        </div>
      )}

      <section className="computers-view__section computers-view__section--host" aria-labelledby="computers-probe-heading">
        <div className="computers-view__section-heading">
          <div>
            <h2 id="computers-probe-heading">{t('computers.probeTitle')}</h2>
            <p>{t('computers.liveNote')}</p>
          </div>
          <button type="button" className="btn secondary" onClick={() => void loadProbe()} disabled={probeLoading}>
            {t('computers.probeAgain')}
          </button>
        </div>
        {probeLoading ? (
          <p className="computers-view__empty">{t('computers.probing')}</p>
        ) : profile ? (
          <ComputerHostSummary profile={profile} stale={probeStale} />
        ) : (
          <p className="computers-view__empty">{t('computers.hostProbeTimeUnavailable')}</p>
        )}
      </section>

      {probe && (
        <section className="computers-view__section" aria-labelledby="computers-backends-heading">
          <div className="computers-view__section-heading">
            <div>
              <h2 id="computers-backends-heading">{t('computers.backendsTitle')}</h2>
            </div>
          </div>
          <ul className="computers-view__backend-grid">
            {probe.backends.map((b) => (
              <li key={b.kind} data-available={b.available ? 'true' : 'false'}>
                <div className="computers-view__backend-heading">
                  <strong>{b.kind}</strong>
                  <span>{levelLabel(t, b.level)}</span>
                </div>
                <span className="computers-view__backend-status">
                  <span aria-hidden="true" />
                  {b.available ? t('computers.backendAvailable') : t('computers.backendUnavailable')}
                </span>
                <p>{b.detail}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="computers-view__section" aria-labelledby="computers-plan-heading">
        <div className="computers-view__section-heading">
          <div>
            <h2 id="computers-plan-heading">{t('computers.planTitle')}</h2>
          </div>
        </div>
        {bots.length === 0 ? (
          <p>{t('computers.noBots')}</p>
        ) : botsWithoutComputers.length === 0 ? (
          <p>{t('computers.allBotsHaveComputers')}</p>
        ) : (
          <div>
            <button type="button" className="btn" data-testid="computers-plan-button" onClick={() => void handlePlan()} disabled={planLoading}>
              {planLoading ? t('computers.planning') : t('computers.planButton')}
            </button>
            {plan ? (
              <div>
                <p>
                  <strong>{t('computers.headroomTitle')}:</strong> {plan.hostHeadroom.cpuCores.toFixed(1)} core ·{' '}
                  {formatBytes(plan.hostHeadroom.ramBytes)} RAM · {formatBytes(plan.hostHeadroom.diskBytes)}{' '}
                  {t('computers.disk')}
                </p>
                {plan.warnings.length > 0 && (
                  <p>
                    <strong>{t('computers.planWarnings')}:</strong> {plan.warnings.join(' ')}
                  </p>
                )}
                <div className="computers-view__table-wrap" role="region" tabIndex={0} aria-label={t('computers.planTitle')} data-testid="computers-plan-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('computers.botLabel')}</th>
                        <th>{t('computers.level')}</th>
                        <th>{t('computers.backend')}</th>
                        <th>{t('computers.cpuAlloc')}</th>
                        <th>{t('computers.ramAlloc')}</th>
                        <th>{t('computers.diskAlloc')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.allocations.map((a) => (
                        <tr key={a.botId}>
                          <td>{botName(a.botId)}</td>
                          <td>
                            {levelLabel(t, a.level)}
                            {a.downgradedFrom ? ` (${t('computers.downgradedFrom', { level: levelLabel(t, a.downgradedFrom) })})` : ''}
                          </td>
                          <td>
                            {a.backend} — {a.backendDetail}
                          </td>
                          <td>{a.cpuCores} core</td>
                          <td>{formatBytes(a.ramBytes)}</td>
                          <td>{formatBytes(a.diskBytes)}</td>
                        </tr>
                      ))}
                    </tbody>

                  </table>
                </div>
                {plan.rejected.length > 0 && (
                  <div>
                    <p>
                      <strong>{t('computers.rejectedTitle')}:</strong>
                    </p>
                    <ul>
                      {plan.rejected.map((r) => (
                        <li key={r.botId}>
                          {botName(r.botId)} — {t('computers.rejectedReason')}: {r.reasonDetail ?? r.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {plan.allocations.length > 0 && (
                  <button type="button" className="btn" onClick={() => void handleCreate()} disabled={busyAction === 'create'}>
                    {busyAction === 'create' ? t('computers.creating') : t('computers.createButton')}
                  </button>
                )}
              </div>
            ) : (
              <p>{t('computers.noPlan')}</p>
            )}
          </div>
        )}
      </section>

      <section className="computers-view__section" aria-labelledby="computers-queue-heading">
        <div className="computers-view__section-heading">
          <div>
            <h2 id="computers-queue-heading">{t('computers.queueTitle')}</h2>
          </div>
        </div>
        <label className="computers-view__auto-shed">
          <input
            type="checkbox"
            checked={queue?.autoShed ?? false}
            disabled={busyAction === 'auto-shed'}
            onChange={(e) => void handleSetAutoShed(e.target.checked)}
          />
          <span>
            <strong>{t('computers.autoShedLabel')}</strong>
            <small>{t('computers.autoShedHint')}</small>
          </span>
        </label>
        {!queue || queue.queue.length === 0 ? (
          <p>{t('computers.queueEmpty')}</p>
        ) : (
          <div className="computers-view__table-wrap" role="region" tabIndex={0} aria-label={t('computers.queueTitle')} data-testid="computers-queue-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('computers.botLabel')}</th>
                  <th>{t('computers.priorityLabel')}</th>
                  <th>{t('computers.queueReason')}</th>
                </tr>
              </thead>
              <tbody>
                {queue.queue.map((entry) => (
                  <tr key={entry.botId}>
                    <td>
                      {botName(entry.botId)}
                      <br />
                      <small>{new Date(entry.enqueuedAt).toLocaleString()}</small>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={priorityInputs[entry.botId] ?? String(entry.priority)}
                        aria-label={t('computers.priorityLabel')}
                        disabled={busyAction === `priority:${entry.botId}`}
                        onChange={(e) =>
                          setPriorityInputs((prev) => ({ ...prev, [entry.botId]: e.target.value }))
                        }
                      />{' '}
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => void handleSetPriority(entry.botId)}
                        disabled={busyAction === `priority:${entry.botId}`}
                      >
                        {t('computers.priorityApply')}
                      </button>
                    </td>
                    <td>{entry.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>

            </table>
          </div>
        )}
      </section>

      <section className="computers-view__section computers-view__section--allocations" aria-labelledby="computers-allocations-heading">
        <div className="computers-view__section-heading">
          <div>
            <h2 id="computers-allocations-heading">{t('computers.allocationsTitle')}</h2>
          </div>
        </div>
        {computersLoading ? (
          <p>{t('computers.loading')}</p>
        ) : computers.length === 0 ? (
          <p>{t('computers.computersEmpty')}</p>
        ) : (
          <div className="computers-view__table-wrap" role="region" tabIndex={0} aria-label={t('computers.allocationsTitle')} data-testid="computers-allocations-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('computers.botLabel')}</th>
                  <th>{t('computers.level')}</th>
                  <th>{t('computers.effectiveLevel')}</th>
                  <th>{t('computers.state')}</th>
                  <th>{t('computers.cpuAlloc')}</th>
                  <th>{t('computers.ramAlloc')}</th>
                  <th>{t('computers.diskUsed')}</th>
                  <th>{t('computers.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {computers.map(({ computer, effectiveLevel, levelWarning, vmNetworkWarning, guestAgentConnected, guestAgentHealth }) => (
                  <tr key={computer.id}>
                    <td>
                      {botName(computer.botId)}
                      <br />
                      <small>{computer.backend} — {computer.backendDetail}</small>
                      {computer.lastError && (
                        <p role="alert">
                          <small>{computer.lastError}</small>
                        </p>
                      )}
                      {computer.state === 'paused' && computer.lastPauseReason && (
                        <p>
                          <small>
                            {t('computers.pausedReason')}: {computer.lastPauseReason}
                          </small>
                        </p>
                      )}
                      {levelWarning && (
                        <p>
                          <small>{levelWarning}</small>
                        </p>
                      )}
                      {vmNetworkWarning && (
                        <p role="alert">
                          <small>{vmNetworkWarning}</small>
                        </p>
                      )}
                      {computer.level === 'vm' && (
                        <p>
                          <small>
                            {t('computers.guestLabel')}: {guestHealthLabel(t, guestAgentHealth)}
                            {guestAgentHealth?.version
                              ? ` — ${t('computers.guestVersion', { version: guestAgentHealth.version })}`
                              : ''}
                            {guestAgentHealth?.uptimeSeconds !== undefined
                              ? ` — ${t('computers.guestUptime', { seconds: guestAgentHealth.uptimeSeconds })}`
                              : ''}
                            {guestAgentConnected === false && guestAgentHealth?.status !== 'ok'
                              ? ` (${t('computers.guestNotConnected')})`
                              : ''}
                          </small>
                          {guestAgentHealth?.hint && (
                            <span>
                              <br />
                              <small>{guestAgentHealth.hint}</small>
                            </span>
                          )}{' '}
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() => void handleCheckGuest(computer.botId)}
                            disabled={busyAction === `guest:${computer.botId}`}
                          >
                            {busyAction === `guest:${computer.botId}`
                              ? t('computers.guestChecking')
                              : t('computers.guestCheck')}
                          </button>
                        </p>
                      )}
                    </td>
                    <td>{levelLabel(t, computer.level)}</td>
                    <td>{levelLabel(t, effectiveLevel)}</td>
                    <td>{stateLabel(t, computer.state)}</td>
                    <td>{computer.cpuCores} core</td>
                    <td>{formatBytes(computer.ramBytes)}</td>
                    <td>{computer.diskUsedBytes != null ? formatBytes(computer.diskUsedBytes) : '—'}</td>
                    <td>
                      {computer.state === 'running' ? (
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => void handleComputerAction(computer.botId, 'pause')}
                          disabled={busyAction === `pause:${computer.botId}`}
                        >
                          {t('computers.pause')}
                        </button>
                      ) : computer.state === 'paused' ? (
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => void handleComputerAction(computer.botId, 'resume')}
                          disabled={busyAction === `resume:${computer.botId}`}
                        >
                          {t('computers.resume')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleComputerAction(computer.botId, 'start')}
                          disabled={busyAction === `start:${computer.botId}`}
                        >
                          {t('computers.start')}
                        </button>
                      )}{' '}
                      {computer.state !== 'stopped' && (
                        <button
                          type="button"
                          className="btn danger"
                          onClick={() => void handleComputerAction(computer.botId, 'stop')}
                          disabled={busyAction === `stop:${computer.botId}`}
                        >
                          {t('computers.stop')}
                        </button>
                      )}
                      {computer.level === 'vm' && (
                        <div>
                          <input
                            type="text"
                            value={vmImageInputs[computer.botId] ?? computer.imagePath ?? ''}
                            placeholder={t('computers.vmImagePlaceholder')}
                            aria-label={t('computers.vmImageLabel')}
                            onChange={(e) =>
                              setVmImageInputs((prev) => ({ ...prev, [computer.botId]: e.target.value }))
                            }
                          />{' '}
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() => void handleSetVmImage(computer.botId)}
                            disabled={busyAction === `image:${computer.botId}`}
                          >
                            {t('computers.vmImageSet')}
                          </button>
                          {!computer.imagePath && <p><small>{t('computers.vmImageMissing')}</small></p>}
                          <label>
                            {t('computers.vmNetworkLabel')}{' '}
                            <select
                              value={computer.vmNetwork ?? 'none'}
                              aria-label={t('computers.vmNetworkLabel')}
                              disabled={busyAction === `network:${computer.botId}`}
                              onChange={(e) =>
                                void handleSetVmNetwork(
                                  computer.botId,
                                  e.target.value === 'nat' ? 'nat' : 'none',
                                )
                              }
                            >
                              <option value="none">{t('computers.vmNetworkNone')}</option>
                              <option value="nat">{t('computers.vmNetworkNat')}</option>
                            </select>
                          </label>
                          <p><small>{t('computers.vmNetworkHint')}</small></p>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>

            </table>
          </div>
        )}
      </section>
    </main>
  );
}
