import type { MachineProfileView } from '../types';
import { useT } from '../i18n/useT';
import { usedPercentFromFreeRatio } from './computerResourcePresentation';
import './ComputerHostSummary.css';

interface Props {
  profile: MachineProfileView;
  stale: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

interface ResourceMeterProps {
  label: string;
  value: number;
  valueText: string;
  testId: string;
}

function ResourceMeter({ label, value, valueText, testId }: ResourceMeterProps) {
  return (
    <div
      className="computer-host-summary__meter"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={valueText}
      data-testid={testId}
    >
      <span style={{ width: `${value}%` }} />
    </div>
  );
}

/**
 * Read-only host diagnostics for Computers. Keeps host capacity information
 * scannable without changing probe/IPC ownership or allocation policy.
 */
export default function ComputerHostSummary({ profile, stale }: Props) {
  const t = useT();
  const probeTimestamp = Date.parse(profile.probedAt);
  const lastUpdatedLabel = Number.isFinite(probeTimestamp) ? new Date(probeTimestamp).toLocaleString() : null;
  // loadPerCore is the one-minute load average divided by logical cores,
  // not CPU utilization. Present the ratio as a number, never as a percent bar.
  const cpuLoadPerCore = profile.cpu.loadPerCore === null || !Number.isFinite(profile.cpu.loadPerCore)
    ? null
    : Math.max(0, profile.cpu.loadPerCore).toFixed(2);
  const memoryUsed = usedPercentFromFreeRatio(profile.memory.freeRatio, profile.memory.totalBytes);

  return (
    <div className="computer-host-summary" data-testid="computer-host-summary">
      <header className="computer-host-summary__identity">
        <div className="computer-host-summary__identity-copy">
          <h4>{profile.hostname}</h4>
          <p>{profile.osVersion} · {profile.os} · {profile.arch}</p>
        </div>
        <span className="badge" data-testid="computer-host-virtualization">
          {profile.virtualization.supported
            ? t('computers.virtualizationSupported')
            : t('computers.virtualizationUnsupported')}
        </span>
      </header>

      <p
        className={`computer-host-summary__freshness${stale ? ' computer-host-summary__freshness--stale' : ''}`}
        data-testid="computer-host-freshness"
        data-stale={stale ? 'true' : 'false'}
        role={stale ? 'status' : undefined}
        aria-live={stale ? 'polite' : undefined}
      >
        {lastUpdatedLabel === null
          ? t('computers.hostProbeTimeUnavailable')
          : stale
            ? t('computers.hostProbeStale', { time: lastUpdatedLabel })
            : t('computers.hostProbeLastUpdated', { time: lastUpdatedLabel })}
      </p>

      <div className="computer-host-summary__grid">
        <section className="computer-host-summary__column" data-testid="computer-host-cpu">
          <div className="computer-host-summary__column-heading">
            <h4>{t('computers.cpu')}</h4>
            <span className="computer-host-summary__metric">
              {t('computers.logicalCores', { count: profile.cpu.logicalCores })}
            </span>
          </div>
          <p className="computer-host-summary__primary">{profile.cpu.model}</p>
          <p className="computer-host-summary__meta">
            {profile.cpu.physicalCores !== null
              ? t('computers.physicalCores', { count: profile.cpu.physicalCores })
              : '—'}
            {profile.cpu.speedMhz !== null ? ` · ${profile.cpu.speedMhz} MHz` : ''}
          </p>
          <p className="computer-host-summary__meta">
            {cpuLoadPerCore !== null ? t('computers.loadPerCore', { ratio: cpuLoadPerCore }) : `${t('computers.load')}: —`}
          </p>
        </section>

        <section className="computer-host-summary__column" data-testid="computer-host-memory">
          <div className="computer-host-summary__column-heading">
            <h4>{t('computers.ram')}</h4>
            {memoryUsed !== null && (
              <span className="computer-host-summary__metric">{memoryUsed}%</span>
            )}
          </div>
          <p className="computer-host-summary__primary">
            {formatBytes(profile.memory.totalBytes)}
          </p>
          <p className="computer-host-summary__meta">
            {formatBytes(profile.memory.freeBytes)} {t('computers.ramFree')}
          </p>
          {memoryUsed !== null && (
            <div className="computer-host-summary__meter-group">
              <div className="computer-host-summary__meter-label">
                <span>{t('computers.ram')}</span>
                <strong>{memoryUsed}%</strong>
              </div>
              <ResourceMeter
                label={t('computers.ram')}
                value={memoryUsed}
                valueText={t('computers.resourceUsedPercent', { percent: memoryUsed })}
                testId="computer-host-memory-used"
              />
            </div>
          )}
        </section>

        <section className="computer-host-summary__column" data-testid="computer-host-disks">
          <div className="computer-host-summary__column-heading">
            <h4>{t('computers.disk')}</h4>
            <span className="computer-host-summary__metric">{profile.disks.length}</span>
          </div>
          {profile.disks.length === 0 ? (
            <p className="computer-host-summary__meta">—</p>
          ) : (
            <ul className="computer-host-summary__disk-list">
              {profile.disks.map((disk) => {
                const used = usedPercentFromFreeRatio(disk.freeRatio, disk.totalBytes);
                const label = `${t('computers.disk')} ${disk.mount}`;
                return (
                  <li key={disk.mount} data-testid="computer-host-disk">
                    <div className="computer-host-summary__meter-label">
                      <strong>{disk.mount}</strong>
                      {used !== null && <span>{used}%</span>}
                    </div>
                    <p className="computer-host-summary__meta">
                      {formatBytes(disk.freeBytes)} {t('computers.ramFree')} / {formatBytes(disk.totalBytes)}
                    </p>
                    {used !== null && (
                      <ResourceMeter
                        label={label}
                        value={used}
                        valueText={t('computers.resourceUsedPercent', { percent: used })}
                        testId="computer-host-disk-used"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="computer-host-summary__column" data-testid="computer-host-capabilities">
          <h4>{t('computers.virtualization')}</h4>
          <p className="computer-host-summary__primary">{profile.virtualization.detail}</p>
          <p className="computer-host-summary__meta">{t('computers.gpu')}</p>
          {profile.gpus.length > 0 ? (
            <ul className="computer-host-summary__gpu-list">
              {profile.gpus.map((gpu, index) => <li key={`${gpu.model}-${index}`}>{gpu.model}</li>)}
            </ul>
          ) : (
            <p className="computer-host-summary__meta">{t('computers.noGpu')}</p>
          )}
          {profile.warnings.length > 0 && (
            <ul className="computer-host-summary__warnings" aria-label={t('computers.planWarnings')}>
              {profile.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
