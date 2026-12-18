import { useCallback, useEffect, useState } from 'react';
import './FleetConsoleView.css';
import type { FleetOverviewView } from '../types';
import { useT } from '../i18n/useT';

/**
 * Fleet overview tab (v1.03) — the fleet-wide picture inside the
 * console: workspace counts by state, allocated vs actually used
 * CPU/RAM/disk, top consumers, quota alerts, and the capacity
 * forecast (linear projection — labelled as an estimate, with the
 * reason shown when the data cannot support one).
 *
 * Data flows over IPC `fleet:overview` (see main.ts): a pure
 * projection of fleet status + quotas + usage samples. Nothing here
 * writes anything.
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

function forecastReasonLabel(
  t: (key: string, vars?: Record<string, string | number>) => string,
  reason?: string,
): string {
  if (reason === 'not-enough-samples') return t('fleetOverview.forecastNotEnoughSamples');
  if (reason === 'not-enough-timespan') return t('fleetOverview.forecastNotEnoughTimespan');
  if (reason === 'not-growing') return t('fleetOverview.forecastNotGrowing');
  if (reason === 'already-full') return t('fleetOverview.forecastAlreadyFull');
  return t('fleetOverview.forecastUnknown');
}

export default function FleetOverviewTab() {
  const t = useT();
  const [overview, setOverview] = useState<FleetOverviewView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await callOpenBot<FleetOverviewView>('fleet:overview', 'getFleetOverview');
      if (!data) {
        setError(t('fleetOverview.loadError'));
        return;
      }
      setOverview(data);
    } catch (err) {
      setError((err as Error).message || t('fleetOverview.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const ramPct = overview && overview.ram.usedPercent !== null ? Math.round(overview.ram.usedPercent * 100) : null;
  const diskPct = overview && overview.disk.usedPercent !== null ? Math.round(overview.disk.usedPercent * 100) : null;

  return (
    <section className="fleet-console-subview fleet-console-overview">
      <header className="fleet-console-subview-header">
        <h3 className="fleet-console-subview-title">{t('fleetOverview.title')}</h3>
        <button className="fleet-console-button" type="button" disabled={loading} onClick={() => void load()}>
          {t('fleet.refresh')}
        </button>
      </header>
      {loading && <p className="fleet-console-state" role="status">{t('marketplace.loading')}</p>}
      {error && <p className="fleet-console-state fleet-console-state--error" role="alert">{error}</p>}
      {!loading && !error && !overview && <p className="fleet-console-state fleet-console-state--error" role="alert">{t('fleetOverview.loadError')}</p>}
      {!loading && !error && overview && (
        <>
      <p className="fleet-console-overview-summary">
        {t('fleetOverview.workspaces', { count: overview.workspaces })} ·{' '}
        {t('fleetOverview.running', { count: overview.byServiceState.running ?? 0 })} ·{' '}
        {t('fleetOverview.alerts', { warning: overview.alerts.warning, breach: overview.alerts.breach })}
      </p>

      <div className="fleet-console-card fleet-console-overview-card">
        <strong>{t('fleetOverview.resources')}</strong>
        <div className="fleet-console-metric-row">
          {t('fleet.ram')}:{' '}
          {overview.ram.used === null
            ? t('fleetConsole.unmeasured')
            : t('fleetConsole.usedOf', { used: formatBytes(overview.ram.used), limit: formatBytes(overview.ram.allocated) })}
          {ramPct !== null ? ` (${ramPct}%)` : ''}
        </div>
        <div className="fleet-console-metric-row">
          {t('fleet.disk')}:{' '}
          {overview.disk.used === null
            ? t('fleetConsole.unmeasured')
            : t('fleetConsole.usedOf', { used: formatBytes(overview.disk.used), limit: formatBytes(overview.disk.allocated) })}
          {diskPct !== null ? ` (${diskPct}%)` : ''}
        </div>
        <div className="fleet-console-metric-row">
          {t('fleet.cpu')}:{' '}
          {overview.cpu.used === null
            ? t('fleetConsole.unmeasured')
            : t('fleetOverview.cpuSeconds', { seconds: Math.round(overview.cpu.used) })}
          {' · '}
          {t('fleetOverview.allocatedCpu', { cores: overview.cpu.allocated })}
        </div>
        <div className="fleet-console-meta fleet-console-overview-quota-meta">
          {t('fleetOverview.quotas', { total: overview.quotas.total, enabled: overview.quotas.enabled })}
        </div>
      </div>

      {overview.topRam.length > 0 && (
        <div className="fleet-console-card fleet-console-overview-card">
          <strong>{t('fleetOverview.topRam')}</strong>
          {overview.topRam.map((row) => (
            <div key={row.workspaceId} className="fleet-console-rank-row">
              {row.name} — {formatBytes(row.used)} ({Math.round(row.share * 100)}%)
            </div>
          ))}
        </div>
      )}
      {overview.topDisk.length > 0 && (
        <div className="fleet-console-card fleet-console-overview-card">
          <strong>{t('fleetOverview.topDisk')}</strong>
          {overview.topDisk.map((row) => (
            <div key={row.workspaceId} className="fleet-console-rank-row">
              {row.name} — {formatBytes(row.used)} ({Math.round(row.share * 100)}%)
            </div>
          ))}
        </div>
      )}

      <div className="fleet-console-card fleet-console-forecast-card">
        <strong>{t('fleetOverview.forecast')}</strong>
        <p className="fleet-console-meta fleet-console-forecast-note">{t('fleetOverview.forecastNote')}</p>
        {overview.forecasts.map((f) => (
          <div key={f.resource} className="fleet-console-rank-row">
            {f.resource === 'ram' ? t('fleet.ram') : t('fleet.disk')}:{' '}
            {f.daysUntilFull === null
              ? forecastReasonLabel(t, f.reason)
              : t('fleetOverview.forecastDays', { days: f.daysUntilFull })}
          </div>
        ))}
      </div>
        </>
      )}
    </section>
  );
}
