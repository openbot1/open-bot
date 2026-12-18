import { useCallback, useEffect, useState } from 'react';
import './FleetConsoleView.css';
import type { PlacementPlanView, QueuedPlacementView } from '../types';
import { useT } from '../i18n/useT';
import { getLocale } from '../i18n';

/**
 * Fleet scheduling tab (v1.03) — placement planning + the durable
 * placement queue, inside the fleet console.
 *
 * Plan: describe what a new bot needs (CPU/RAM/disk + strategy) and
 * the scheduler ranks every workspace by fit — the plan is
 * read-only, it never moves a bot. Queue: requests that fit nowhere
 * right now wait here until capacity frees up; an admin claims or
 * cancels them. Data flows over IPC `fleet:schedule-*` (see main.ts).
 */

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

const MB = 1024 ** 2;
const GB = 1024 ** 3;

export default function FleetScheduleTab() {
  const t = useT();
  const [botId, setBotId] = useState('');
  const [cpu, setCpu] = useState('1');
  const [ramMb, setRamMb] = useState('1024');
  const [diskGb, setDiskGb] = useState('10');
  const [strategy, setStrategy] = useState<'spread' | 'binpack'>('spread');
  const [plan, setPlan] = useState<PlacementPlanView | null>(null);
  const [queue, setQueue] = useState<QueuedPlacementView[]>([]);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadQueue = useCallback(async () => {
    setQueueLoading(true);
    setQueueError(null);
    try {
      const data = await callOpenBot<QueuedPlacementView[]>('fleet:schedule-queue', 'listScheduleQueue');
      if (!data) throw new Error(t('fleetSchedule.queueLoadError'));
      setQueue(data);
    } catch (err) {
      setQueueError((err as Error).message || t('fleetSchedule.queueLoadError'));
    } finally {
      setQueueLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  function parsedRequest(): { botId: string; cpuCores: number; ramBytes: number; diskBytes: number } | null {
    const cpuCores = Number(cpu);
    const ramBytes = Number(ramMb) * MB;
    const diskBytes = Number(diskGb) * GB;
    if (!botId.trim() || !Number.isFinite(cpuCores) || cpuCores <= 0 || !Number.isFinite(ramBytes) || ramBytes <= 0 || !Number.isFinite(diskBytes) || diskBytes <= 0) {
      return null;
    }
    return { botId: botId.trim(), cpuCores, ramBytes, diskBytes };
  }

  async function handlePlan() {
    const request = parsedRequest();
    setError(null);
    setNotice(null);
    if (!request) {
      setError(t('fleetSchedule.invalidRequest'));
      return;
    }
    setLoading(true);
    try {
      const result = await callOpenBot<PlacementPlanView>('fleet:schedule-plan', 'planFleetPlacement', {
        ...request,
        strategy,
      });
      if (!result) throw new Error(t('fleetSchedule.planError'));
      setPlan(result);
    } catch (err) {
      setError((err as Error).message || t('fleetSchedule.planError'));
    } finally {
      setLoading(false);
    }
  }

  async function handleEnqueue() {
    const request = parsedRequest();
    setError(null);
    setNotice(null);
    if (!request) {
      setError(t('fleetSchedule.invalidRequest'));
      return;
    }
    setBusy(true);
    try {
      const entry = await callOpenBot<QueuedPlacementView>('fleet:schedule-enqueue', 'enqueuePlacement', {
        ...request,
        strategy,
      });
      if (!entry) throw new Error(t('fleetSchedule.enqueueError'));
      setNotice(t('fleetSchedule.enqueued'));
      await loadQueue();
    } catch (err) {
      setError((err as Error).message || t('fleetSchedule.enqueueError'));
    } finally {
      setBusy(false);
    }
  }

  async function handleClaim(id: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const claimed = await callOpenBot<QueuedPlacementView>('fleet:schedule-claim', 'claimPlacement', id);
      if (!claimed) throw new Error(t('fleetSchedule.queueActionError'));
      setNotice(t('fleetSchedule.claimed'));
      await loadQueue();
    } catch (err) {
      setError((err as Error).message || t('fleetSchedule.queueActionError'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(id: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const cancelled = await callOpenBot<QueuedPlacementView>('fleet:schedule-cancel', 'cancelPlacement', { id });
      if (!cancelled) throw new Error(t('fleetSchedule.queueActionError'));
      setNotice(t('fleetSchedule.cancelled'));
      await loadQueue();
    } catch (err) {
      setError((err as Error).message || t('fleetSchedule.queueActionError'));
    } finally {
      setBusy(false);
    }
  }

  const waiting = queue.filter((q) => q.status === 'waiting');

  return (
    <section className="fleet-console-subview fleet-console-schedule">
      <header className="fleet-console-subview-heading">
        <h3 className="fleet-console-subview-title">{t('fleetSchedule.title')}</h3>
        <p className="fleet-console-subview-description">{t('fleetSchedule.subtitle')}</p>
      </header>

      <div className="fleet-console-card fleet-console-schedule-form">
        <div className="fleet-console-form-row">
          <input
            type="text"
            aria-label={t('fleetSchedule.botIdPlaceholder')}
            value={botId}
            onChange={(e) => setBotId(e.target.value)}
            placeholder={t('fleetSchedule.botIdPlaceholder')}
            className="fleet-console-input--wide"
          />
          <label>
            {t('fleetConsole.quotaCpu')}{' '}
            <input type="number" min="0" step="any" className="fleet-console-input--cpu" value={cpu} onChange={(e) => setCpu(e.target.value)} />
          </label>
          <label>
            {t('fleetConsole.quotaRam')}{' '}
            <input type="number" min="0" step="any" className="fleet-console-input--ram" value={ramMb} onChange={(e) => setRamMb(e.target.value)} />
          </label>
          <label>
            {t('fleetConsole.quotaDisk')}{' '}
            <input type="number" min="0" step="any" className="fleet-console-input--disk" value={diskGb} onChange={(e) => setDiskGb(e.target.value)} />
          </label>
          <label>
            {t('fleetSchedule.strategy')}{' '}
            <select value={strategy} onChange={(e) => setStrategy(e.target.value as 'spread' | 'binpack')}>
              <option value="spread">{t('fleetSchedule.strategySpread')}</option>
              <option value="binpack">{t('fleetSchedule.strategyBinpack')}</option>
            </select>
          </label>
        </div>
        <div className="fleet-console-form-row fleet-console-schedule-actions">
          <button type="button" className="fleet-console-button fleet-console-button--primary" disabled={loading || busy} onClick={() => void handlePlan()}>
            {t('fleetSchedule.plan')}
          </button>
          <button type="button" className="fleet-console-button" disabled={loading || busy} onClick={() => void handleEnqueue()}>
            {t('fleetSchedule.enqueue')}
          </button>
        </div>
      </div>

      {error && <p className="fleet-console-state fleet-console-state--error" role="alert">{error}</p>}
      {notice && <p className="fleet-console-state fleet-console-state--success" role="status">{notice}</p>}

      {plan && (
        <div className="fleet-console-plan">
          <h4 className="fleet-console-section-title">{t('fleetSchedule.planResult')}</h4>
          {plan.best ? (
            <p className="fleet-console-fit-state" data-fit="fits">
              {t('fleetSchedule.best', { name: plan.best.workspaceName })} — {plan.best.reason}
            </p>
          ) : (
            <p className="fleet-console-fit-state" data-fit="no-fit">{t('fleetSchedule.noFit')}</p>
          )}
          {plan.candidates.map((c) => (
            <article key={c.workspaceId} className="fleet-console-card fleet-console-candidate-card">
              <div className="fleet-console-candidate-heading">
                <strong>{c.workspaceName}</strong>
                <span>
                  {c.fit === 'fits'
                    ? t('fleetSchedule.fits')
                    : c.fit === 'no-fit'
                      ? t('fleetSchedule.noFitShort')
                      : t('fleetSchedule.notEligible')}{' '}
                  · {t('fleetSchedule.score', { score: Math.round(c.score * 100) })}
                </span>
              </div>
              <p className="fleet-console-meta">{c.reason}</p>
              <p className="fleet-console-meta">
                {t('fleetSchedule.headroomAfter')}: {c.headroomAfter.cpuCores} CPU ·{' '}
                {formatBytes(c.headroomAfter.ramBytes)} {t('fleet.ram')} · {formatBytes(c.headroomAfter.diskBytes)}{' '}
                {t('fleet.disk')}
              </p>
            </article>
          ))}
        </div>
      )}

      <div className="fleet-console-subview-header">
        <h4 className="fleet-console-section-title fleet-console-queue-title">
          {t('fleetSchedule.queue')} {waiting.length > 0 ? `(${waiting.length})` : ''}
        </h4>
        <button type="button" className="fleet-console-button" disabled={queueLoading || busy} onClick={() => void loadQueue()}>
          {t('fleet.refresh')}
        </button>
      </div>
      {queueLoading && <p className="fleet-console-state" role="status">{t('marketplace.loading')}</p>}
      {queueError && <p className="fleet-console-state fleet-console-state--error" role="alert">{queueError}</p>}
      {!queueLoading && !queueError && waiting.length === 0 && <p className="fleet-console-empty">{t('fleetSchedule.queueEmpty')}</p>}
      {!queueLoading && !queueError && waiting.map((q) => (
        <article key={q.id} className="fleet-console-card fleet-console-queue-card">
          <div className="fleet-console-queue-row">
            <div>
              <strong>{q.request.botId}</strong>{' '}
              <span className="fleet-console-meta">
                · {q.request.cpuCores} CPU · {formatBytes(q.request.ramBytes)} {t('fleet.ram')} ·{' '}
                {formatBytes(q.request.diskBytes)} {t('fleet.disk')} · {q.requestedBy} ·{' '}
                {new Date(q.requestedAt).toLocaleString(getLocale())}
              </span>
            </div>
            <div className="fleet-console-queue-actions">
              <button type="button" className="fleet-console-button" disabled={busy} onClick={() => void handleClaim(q.id)}>
                {t('fleetSchedule.claim')}
              </button>
              <button type="button" className="fleet-console-button" disabled={busy} onClick={() => void handleCancel(q.id)}>
                {t('fleetSchedule.cancel')}
              </button>
            </div>
          </div>
          </article>
        ))}
    </section>
  );
}
