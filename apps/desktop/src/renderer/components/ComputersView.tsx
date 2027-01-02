import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { BotConfigLike, ComputerPlanView, ComputerQueueView, ComputerStatusView, ComputersProbeView, GuestAgentHealthView } from '../types';
import { useT } from '../i18n/useT';
import { redactComputerErrorMessage } from './computersErrorRedaction';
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

function handleTableRegionKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
  // Do not intercept keys while a control inside the table has focus.
  // The region itself owns the horizontal keyboard-scroll contract.
  if (event.target !== event.currentTarget) return;
  const region = event.currentTarget;
  const maxScrollLeft = Math.max(0, region.scrollWidth - region.clientWidth);
  const step = Math.max(48, Math.round(region.clientWidth * 0.8));
  let nextScrollLeft: number | null = null;
  if (event.key === 'ArrowRight') nextScrollLeft = Math.min(maxScrollLeft, region.scrollLeft + step);
  else if (event.key === 'ArrowLeft') nextScrollLeft = Math.max(0, region.scrollLeft - step);
  else if (event.key === 'Home') nextScrollLeft = 0;
  else if (event.key === 'End') nextScrollLeft = maxScrollLeft;
  if (nextScrollLeft === null) return;
  event.preventDefault();
  region.scrollTo({ left: nextScrollLeft, behavior: 'auto' });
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

function isQueueMutationKey(key: string): boolean {
  return key === 'create' ||
    key === 'shed' ||
    key === 'auto-shed' ||
    key.startsWith('priority:');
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
  const [busyActions, setBusyActions] = useState<Set<string>>(() => new Set());
  const [vmImageInputs, setVmImageInputs] = useState<Record<string, string>>({});
  const [shedMessage, setShedMessage] = useState<string | null>(null);
  // v0.90c: scheduler queue + auto-shed opt-in + priority drafts.
  const [queue, setQueue] = useState<ComputerQueueView | null>(null);
  const [priorityInputs, setPriorityInputs] = useState<Record<string, string>>({});
  const [workspaceLiveStatus, setWorkspaceLiveStatus] = useState('');
  // Guards overlapping polls (a slow IPC reply must not pile up).
  const listInFlight = useRef(false);
  const listInFlightRequestId = useRef<number | null>(null);
  const listRefreshPending = useRef(false);
  // Preserve the visible initial/manual loading state when a mutation invalidates
  // an in-flight read and its coalesced refresh must run after the mutation.
  const listRefreshShowLoading = useRef(false);
  const loadComputersRef = useRef<(quiet?: boolean) => Promise<void>>(async () => {});
  const probeInFlight = useRef(false);
  const listRequestGeneration = useRef(0);
  const probeRequestGeneration = useRef(0);
  const queueLoadGeneration = useRef(0);
  const mountedRef = useRef(false);
  // An action-per-bot map is required because independent rows can work in
  // parallel. A scalar busy marker lets one completion unlock another
  // still-running operation.
  const busyActionKeysRef = useRef<Set<string>>(new Set());

  const beginBusyAction = (key: string): (() => void) | null => {
    const isComputerMutation = key.startsWith('computer-mutation:');
    const isQueueMutation = isQueueMutationKey(key);
    const hasComputerMutation = [...busyActionKeysRef.current].some((activeKey) =>
      activeKey.startsWith('computer-mutation:'),
    );
    const hasQueueMutation = [...busyActionKeysRef.current].some(isQueueMutationKey);
    if (
      busyActionKeysRef.current.has(key) ||
      (isQueueMutation && (hasComputerMutation || hasQueueMutation)) ||
      (isComputerMutation && hasQueueMutation)
    ) return null;
    busyActionKeysRef.current.add(key);
    setBusyActions(new Set(busyActionKeysRef.current));
    return () => {
      if (!busyActionKeysRef.current.delete(key)) return;
      if (mountedRef.current) setBusyActions(new Set(busyActionKeysRef.current));
    };
  };
  const isBusyAction = (key: string) => busyActions.has(key);
  // Lifecycle and VM configuration mutate the same per-bot resource. Share
  // one lock so Pause/Resume/Stop or a network/image update cannot overlap.
  const computerMutationKey = (botId: string) => `computer-mutation:${botId}`;
  const hasComputerMutationInFlight = [...busyActions].some((key) => key.startsWith('computer-mutation:'));
  const hasQueueMutationInFlight = [...busyActions].some(isQueueMutationKey);

  const botName = useCallback(
    (botId: string): string => bots.find((b) => b.id === botId)?.name ?? botId,
    [bots],
  );

  const loadProbe = useCallback(async (quiet = false) => {
    // Check the guards before setting UI state: a manual click that overlaps
    // a quiet poll must not leave a spinner that the quiet poll will not clear.
    if (!mountedRef.current || probeInFlight.current) return;
    const requestId = ++probeRequestGeneration.current;
    const isCurrent = () =>
      mountedRef.current && probeRequestGeneration.current === requestId;
    if (!quiet) setProbeLoading(true);
    probeInFlight.current = true;
    setError(null);
    try {
      const data = await callOpenBot<ComputersProbeView>('computers:probe', 'probeComputers');
      if (!isCurrent()) return;
      if (data) {
        setProbe((prev) => (sameJson(prev, data) ? prev : data));
        setProbeStale(false);
      } else {
        setProbeStale(true);
        if (!quiet) setError(t('computers.loadError'));
      }
    } catch (err) {
      if (isCurrent()) {
        setProbeStale(true);
        if (!quiet) setError(redactComputerErrorMessage(err, t('computers.loadError')));
      }
    } finally {
      if (probeRequestGeneration.current === requestId) {
        probeInFlight.current = false;
        if (!quiet && mountedRef.current) setProbeLoading(false);
      }
    }
  }, [t]);

  const loadComputers = useCallback(async (quiet = false) => {
    const mutationInFlight = [...busyActionKeysRef.current].some((key) =>
      key.startsWith('computer-mutation:') || isQueueMutationKey(key),
    );
    if (!mountedRef.current || listInFlight.current || mutationInFlight) return;
    const requestId = ++listRequestGeneration.current;
    const isCurrent = () =>
      mountedRef.current && listRequestGeneration.current === requestId;
    if (!quiet) {
      listRefreshShowLoading.current = true;
      setComputersLoading(true);
    }
    listInFlight.current = true;
    listInFlightRequestId.current = requestId;
    try {
      const list = await callOpenBot<ComputerStatusView[]>('computers:list', 'listComputers');
      if (!isCurrent()) return;
      if (list) setComputers((prev) => (sameJson(prev, list) ? prev : list));
    } catch (err) {
      if (isCurrent() && !quiet) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      // A mutation may invalidate this snapshot while IPC is in flight. Only
      // the request that owns the in-flight slot may release it; this also
      // keeps an old StrictMode/unmounted request from clearing a newer slot.
      if (listInFlightRequestId.current === requestId) {
        listInFlight.current = false;
        listInFlightRequestId.current = null;
        if (isCurrent() && mountedRef.current) {
          setComputersLoading(false);
          listRefreshShowLoading.current = false;
        }
        if (mountedRef.current && listRefreshPending.current) {
          const mutationInFlight = [...busyActionKeysRef.current].some((key) =>
            key.startsWith('computer-mutation:') || isQueueMutationKey(key),
          );
          if (!mutationInFlight) {
            listRefreshPending.current = false;
            const refreshQuiet = !listRefreshShowLoading.current;
            void loadComputersRef.current(refreshQuiet);
          }
        }
      }
    }
  }, [t]);
  loadComputersRef.current = loadComputers;

  const refreshComputersAfterMutation = () => {
    if (!mountedRef.current) return;
    listRefreshPending.current = true;
    const mutationInFlight = [...busyActionKeysRef.current].some((key) =>
      key.startsWith('computer-mutation:') || isQueueMutationKey(key),
    );
    if (mutationInFlight || listInFlight.current) return;
    listRefreshPending.current = false;
    const refreshQuiet = !listRefreshShowLoading.current;
    void loadComputersRef.current(refreshQuiet);
  };

  const beginBusyMutation = (key: string): (() => void) | null => {
    const releaseBusyAction = beginBusyAction(key);
    if (!releaseBusyAction) return null;
    // Invalidate a list read that started before this mutation. Polls are
    // paused until the final overlapping mutation releases its own lock.
    listRequestGeneration.current += 1;
    listRefreshPending.current = true;
    return () => {
      releaseBusyAction();
      refreshComputersAfterMutation();
    };
  };

  const loadQueue = useCallback(async () => {
    const requestId = ++queueLoadGeneration.current;
    const isCurrent = () =>
      mountedRef.current && queueLoadGeneration.current === requestId;
    try {
      const data = await callOpenBot<ComputerQueueView>('computers:queue', 'getComputerQueue');
      if (data && isCurrent()) setQueue((prev) => (sameJson(prev, data) ? prev : data));
    } catch (err) {
      if (isCurrent()) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    }
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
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
      mountedRef.current = false;
      listRequestGeneration.current += 1;
      probeRequestGeneration.current += 1;
      listInFlight.current = false;
      listInFlightRequestId.current = null;
      listRefreshPending.current = false;
      listRefreshShowLoading.current = false;
      probeInFlight.current = false;
      queueLoadGeneration.current += 1;
      clearInterval(listTimer);
      clearInterval(probeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadProbe, loadComputers, loadQueue]);

  // Keep the announcement node mounted from the first render; populate it
  // after mount so assistive technology observes loading state transitions.
  useEffect(() => {
    setWorkspaceLiveStatus(
      probeLoading ? t('computers.probing') : computersLoading ? t('computers.loading') : '',
    );
  }, [probeLoading, computersLoading, t]);

  const botsWithoutComputers = bots.filter((b) => !computers.some((c) => c.computer.botId === b.id));

  async function handlePlan() {
    if (botsWithoutComputers.length === 0) return;
    setPlanLoading(true);
    setActionError(null);
    try {
      const data = await callOpenBot<ComputerPlanView>('computers:plan', 'planComputers', {
        botIds: botsWithoutComputers.map((b) => b.id),
      });
      if (!mountedRef.current) return;
      if (data) setPlan(data);
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      if (mountedRef.current) setPlanLoading(false);
    }
  }

  async function handleCreate() {
    if (botsWithoutComputers.length === 0) return;
    const releaseBusyAction = beginBusyMutation('create');
    if (!releaseBusyAction) return;
    setActionError(null);
    try {
      const list = await callOpenBot<ComputerStatusView[]>('computers:create', 'createComputers', {
        botIds: botsWithoutComputers.map((b) => b.id),
      });
      if (!mountedRef.current) return;
      if (list) {
        setComputers(list);
        setPlan(null);
        queueLoadGeneration.current += 1;
        await loadQueue();
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleComputerAction(botId: string, action: 'start' | 'pause' | 'resume' | 'stop') {
    const releaseBusyAction = beginBusyMutation(computerMutationKey(botId));
    if (!releaseBusyAction) return;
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
      if (!mountedRef.current) return;
      if (updated) {
        setComputers((prev) =>
          prev.map((c) => (c.computer.botId === botId ? updated : c)),
        );
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleSetVmNetwork(botId: string, network: 'none' | 'nat') {
    const releaseBusyAction = beginBusyMutation(computerMutationKey(botId));
    if (!releaseBusyAction) return;
    setActionError(null);
    try {
      const updated = await callOpenBot<ComputerStatusView>('computers:set-vm-network', 'setComputerVmNetwork', {
        botId,
        network,
      });
      if (!mountedRef.current) return;
      if (updated) {
        setComputers((prev) =>
          prev.map((c) => (c.computer.botId === botId ? updated : c)),
        );
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleSetVmImage(botId: string) {
    const imagePath = (vmImageInputs[botId] ?? '').trim();
    if (!imagePath) return;
    const releaseBusyAction = beginBusyMutation(computerMutationKey(botId));
    if (!releaseBusyAction) return;
    setActionError(null);
    try {
      const updated = await callOpenBot<ComputerStatusView>('computers:set-vm-image', 'setComputerVmImage', {
        botId,
        imagePath,
      });
      if (!mountedRef.current) return;
      if (updated) {
        setComputers((prev) =>
          prev.map((c) => (c.computer.botId === botId ? updated : c)),
        );
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleShed() {
    const releaseBusyAction = beginBusyMutation('shed');
    if (!releaseBusyAction) return;
    setActionError(null);
    setShedMessage(null);
    try {
      const result = await callOpenBot<{ paused: string[] }>('computers:shed', 'shedComputers');
      if (!mountedRef.current) return;
      if (result) {
        queueLoadGeneration.current += 1;
        setShedMessage(t('computers.shedDone', { count: result.paused.length }));
        await loadQueue();
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleSetPriority(botId: string) {
    const raw = (priorityInputs[botId] ?? '').trim();
    const priority = Number(raw);
    if (raw === '' || !Number.isFinite(priority) || Math.floor(priority) !== priority || priority < 0 || priority > 100) {
      setActionError(t('computers.priorityInvalid'));
      return;
    }
    const releaseBusyAction = beginBusyMutation(`priority:${botId}`);
    if (!releaseBusyAction) return;
    setActionError(null);
    try {
      const data = await callOpenBot<ComputerQueueView>('computers:set-priority', 'setComputerPriority', {
        botId,
        priority,
      });
      if (!mountedRef.current) return;
      if (data) {
        queueLoadGeneration.current += 1;
        setQueue(data);
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleSetAutoShed(enabled: boolean) {
    const releaseBusyAction = beginBusyMutation('auto-shed');
    if (!releaseBusyAction) return;
    setActionError(null);
    try {
      const data = await callOpenBot<ComputerQueueView>('computers:set-auto-shed', 'setComputerAutoShed', {
        enabled,
      });
      if (!mountedRef.current) return;
      if (data) {
        queueLoadGeneration.current += 1;
        setQueue(data);
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  async function handleCheckGuest(botId: string) {
    const releaseBusyAction = beginBusyAction(`guest:${botId}`);
    if (!releaseBusyAction) return;
    setActionError(null);
    try {
      const health = await callOpenBot<GuestAgentHealthView>('computers:guest-health', 'checkComputerGuestHealth', botId);
      if (!mountedRef.current) return;
      if (health) {
        setComputers((prev) =>
          prev.map((c) =>
            c.computer.botId === botId ? { ...c, guestAgentHealth: health } : c,
          ),
        );
      }
    } catch (err) {
      if (mountedRef.current) setActionError(redactComputerErrorMessage(err, t('computers.actionError')));
    } finally {
      releaseBusyAction();
    }
  }

  const profile = probe?.profile ?? null;
  const busy = probe?.busy || plan?.busy || false;

  return (
    <main className="computers-view" data-testid="computers-workspace" aria-labelledby="computers-workspace-heading">
      <span className="computers-view__live-status" data-testid="computers-loading-announcement" role="status" aria-live="polite" aria-atomic="true">{workspaceLiveStatus}</span>
      <header className="computers-view__hero">
        <div className="computers-view__title-block">
          <h1 id="computers-workspace-heading">{t('computers.title')}</h1>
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
        <div className="computers-view__alerts">
          {error && (
            <div className="computers-view__alert computers-view__alert--error" role="alert" aria-live="assertive" aria-atomic="true">
              <span>{error}</span>
              <button type="button" className="btn secondary" onClick={() => void loadProbe()}>
                {t('computers.retry')}
              </button>
            </div>
          )}
          {actionError && (
            <p className="computers-view__alert computers-view__alert--error" role="alert" aria-live="assertive" aria-atomic="true">{actionError}</p>
          )}
          {shedMessage && (
            <p className="computers-view__alert computers-view__alert--success" role="status" aria-live="polite">
              {shedMessage}
            </p>
          )}
          {busy && (
            <div className="computers-view__alert computers-view__alert--busy" role="status" aria-live="polite">
              <span>{t('computers.busy')}</span>
              <button type="button" className="btn danger" onClick={() => void handleShed()} disabled={hasQueueMutationInFlight || hasComputerMutationInFlight}>
                {isBusyAction('shed') ? t('computers.shedding') : t('computers.shedButton')}
              </button>
            </div>
          )}
        </div>
      )}

      <section className="computers-view__section computers-view__section--host" aria-labelledby="computers-probe-heading">
        <div className="computers-view__section-heading">
          <div>
            <h2 id="computers-probe-heading">{t('computers.probeTitle')}</h2>
          </div>
          <button type="button" className="btn secondary" onClick={() => void loadProbe()} disabled={probeLoading}>
            {t('computers.probeAgain')}
          </button>
        </div>
        {probeLoading ? (
          <p className="computers-view__empty" aria-hidden="true">{t('computers.probing')}</p>
        ) : profile ? (
          <ComputerHostSummary profile={profile} stale={probeStale} />
        ) : null}
      </section>

      {probe && (
        <section className="computers-view__section" aria-labelledby="computers-backends-heading">
          <div className="computers-view__section-heading">
            <div>
              <h2 id="computers-backends-heading">{t('computers.backendsTitle')}</h2>
            </div>
          </div>
          <ul
            className="computers-view__backend-list"
            aria-label={t('computers.backendsTitle')}
          >
            {probe.backends.map((b) => (
              <li key={b.kind} className="computers-view__backend-row" data-available={b.available ? 'true' : 'false'}>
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
                <div
                  className="computers-view__table-wrap"
                  role="region"
                  tabIndex={0}
                  aria-label={t('computers.planTitle')}
                  aria-describedby="computers-plan-table-help"
                  onKeyDown={handleTableRegionKeyDown}
                  data-testid="computers-plan-table-wrap"
                >
                  <span className="computers-view__table-help" id="computers-plan-table-help">{t('computers.tableScrollHelp')}</span>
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
                  <button type="button" className="btn computers-view__plan-create" data-testid="computers-plan-create" onClick={() => void handleCreate()} disabled={hasQueueMutationInFlight || hasComputerMutationInFlight}>
                    {isBusyAction('create') ? t('computers.creating') : t('computers.createButton')}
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
            disabled={hasQueueMutationInFlight || hasComputerMutationInFlight}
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
          <div
            className="computers-view__table-wrap"
            role="region"
            tabIndex={0}
            aria-label={t('computers.queueTitle')}
            aria-describedby="computers-queue-table-help"
            onKeyDown={handleTableRegionKeyDown}
            data-testid="computers-queue-table-wrap"
          >
            <span className="computers-view__table-help" id="computers-queue-table-help">{t('computers.tableScrollHelp')}</span>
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
                        disabled={hasQueueMutationInFlight || hasComputerMutationInFlight}
                        onChange={(e) =>
                          setPriorityInputs((prev) => ({ ...prev, [entry.botId]: e.target.value }))
                        }
                      />{' '}
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => void handleSetPriority(entry.botId)}
                        disabled={hasQueueMutationInFlight || hasComputerMutationInFlight}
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
          <p aria-hidden="true">{t('computers.loading')}</p>
        ) : computers.length === 0 ? (
          <p>{t('computers.computersEmpty')}</p>
        ) : (
          <div
            className="computers-view__table-wrap"
            role="region"
            tabIndex={0}
            aria-label={t('computers.allocationsTitle')}
            aria-describedby="computers-allocations-table-help"
            onKeyDown={handleTableRegionKeyDown}
            data-testid="computers-allocations-table-wrap"
          >
            <span className="computers-view__table-help" id="computers-allocations-table-help">{t('computers.tableScrollHelp')}</span>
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
                        <p role="status" aria-live="polite" aria-atomic="true">
                          <small>{redactComputerErrorMessage(computer.lastError, t('computers.actionError'))}</small>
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
                            disabled={isBusyAction(`guest:${computer.botId}`)}
                          >
                            {isBusyAction(`guest:${computer.botId}`)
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
                          disabled={hasQueueMutationInFlight || isBusyAction(computerMutationKey(computer.botId))}
                        >
                          {t('computers.pause')}
                        </button>
                      ) : computer.state === 'paused' ? (
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => void handleComputerAction(computer.botId, 'resume')}
                          disabled={hasQueueMutationInFlight || isBusyAction(computerMutationKey(computer.botId))}
                        >
                          {t('computers.resume')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleComputerAction(computer.botId, 'start')}
                          disabled={hasQueueMutationInFlight || isBusyAction(computerMutationKey(computer.botId))}
                        >
                          {t('computers.start')}
                        </button>
                      )}{' '}
                      {computer.state !== 'stopped' && (
                        <button
                          type="button"
                          className="btn danger"
                          onClick={() => void handleComputerAction(computer.botId, 'stop')}
                          disabled={hasQueueMutationInFlight || isBusyAction(computerMutationKey(computer.botId))}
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
                            disabled={hasQueueMutationInFlight || isBusyAction(computerMutationKey(computer.botId))}
                          >
                            {t('computers.vmImageSet')}
                          </button>
                          {!computer.imagePath && <p><small>{t('computers.vmImageMissing')}</small></p>}
                          <label>
                            {t('computers.vmNetworkLabel')}{' '}
                            <select
                              value={computer.vmNetwork ?? 'none'}
                              aria-label={t('computers.vmNetworkLabel')}
                              disabled={hasQueueMutationInFlight || isBusyAction(computerMutationKey(computer.botId))}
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
