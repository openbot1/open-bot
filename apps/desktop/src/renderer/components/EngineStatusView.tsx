import { useEffect, useRef, useState } from 'react';
import type { DetectedEnginesView } from '../types';
import type { TFunction } from '../i18n/useT';
import { changedEngineStatusEntries } from './engineStatusAnnouncement';
import { useT } from '../i18n/useT';
import { engineStatusDomId } from './engineStatusDomId';
import { filterEngineInventory, type EngineInventoryStatusFilter } from './engineInventoryFilter';

/**
 * EngineStatusView (M4) — the engine status inventory for Settings →
 * Engines. Every engine is a compact responsive card with its current
 * availability, explicit opt-in control, diagnostics and actions.
 *
 * Data and actions remain owned by SettingsBotModelTab / SettingsView:
 * this component does not detect, enable, disable, edit or remove an
 * engine itself. Custom ACP rows keep their existing Edit / Remove
 * callbacks.
 */

type Engine = DetectedEnginesView['engines'][string];

function engineStatusTextFor(engine: Engine, t: TFunction): string {
  if (engine.status === 'available') return t('settings.enginesAvailable');
  if (engine.status === 'unknown') return t('settings.enginesUnknown');
  return t('settings.enginesUnavailable');
}

interface Props {
  engines: DetectedEnginesView;
  fullRedetecting: boolean;
  /** Kinds currently being re-detected; scans for different engines may overlap. */
  redetectingKinds: ReadonlySet<string>;
  pendingEngineKinds: ReadonlySet<string>;
  pendingCustomCliRemovalKinds: ReadonlySet<string>;
  customCliSaving: boolean;
  onToggle: (kind: string, enabled: boolean) => void;
  onRedetectOne: (kind: string) => void;
  onEditCustom: (engine: Engine) => void;
  onRemoveCustom: (engine: Engine) => void;
}

export default function EngineStatusView({
  engines,
  fullRedetecting,
  redetectingKinds,
  pendingEngineKinds,
  pendingCustomCliRemovalKinds,
  customCliSaving,
  onToggle,
  onRedetectOne,
  onEditCustom,
  onRemoveCustom,
}: Props) {
  const t = useT();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<EngineInventoryStatusFilter>('all');
  const allEngines = Object.values(engines.engines);
  const visibleEngines = filterEngineInventory(allEngines, searchQuery, statusFilter);

  /** An engine's unavailable reason (code -> i18n text). */
  const engineReasonText = (engine: Engine): string => {
    // A custom CLI without a status command reports 'unknown'
    // (sign-in state not checked) — show that instead of a reason code.
    if (engine.status === 'unknown') return t('settings.enginesReasonUnknown');
    switch (engine.reason) {
      case 'not-installed':
        return t('settings.enginesReasonNotInstalled');
      case 'version-too-old':
        return t('settings.enginesReasonVersionTooOld', {
          version: engine.version ?? '?',
          minVersion: engine.minVersion,
        });
      case 'not-signed-in':
        return t('settings.enginesReasonNotSignedIn');
      case 'version-probe-failed':
        return t('settings.enginesReasonProbeFailed');
      case 'auth-check-failed':
        return t('settings.enginesReasonAuthFailed');
      default:
        return engine.reasonDetail ?? '';
    }
  };

  const engineStatusText = (engine: Engine): string => engineStatusTextFor(engine, t);

  // Keep per-card badges navigable but quiet. A single atomic live region
  // announces only the rows whose status actually changed after a scan.
  const previousStatusSnapshotRef = useRef(
    new Map(Object.values(engines.engines).map((engine) => [engine.kind, engine.status])),
  );
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  useEffect(() => {
    const currentEngines = Object.values(engines.engines);
    const changed = changedEngineStatusEntries(previousStatusSnapshotRef.current, currentEngines);
    previousStatusSnapshotRef.current = new Map(
      currentEngines.map((engine) => [engine.kind, engine.status]),
    );
    if (changed.length === 0) return;
    setStatusAnnouncement(
      changed.map((engine) => `${engine.label}: ${engineStatusTextFor(engine, t)}`).join('. '),
    );
  }, [engines, t]);

  return (
    <>
      <span
        className="engine-status-announcement"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusAnnouncement}
      </span>
      <div className="engine-status-toolbar" role="search" aria-label={t('settings.enginesTitle')}>
        <div className="engine-status-search">
          <label className="engine-status-visually-hidden" htmlFor="engine-status-search">
            {t('settings.enginesSearchLabel')}
          </label>
          <input
            id="engine-status-search"
            type="search"
            value={searchQuery}
            placeholder={t('settings.enginesSearchPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setSearchQuery(event.target.value)}
            data-testid="engine-status-search"
          />
        </div>
        <div className="engine-status-filter">
          <label className="engine-status-visually-hidden" htmlFor="engine-status-filter">
            {t('settings.enginesStatusFilterLabel')}
          </label>
          <select
            id="engine-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as EngineInventoryStatusFilter)}
            data-testid="engine-status-filter"
          >
            <option value="all">{t('settings.enginesFilterAll')}</option>
            <option value="available">{t('settings.enginesFilterAvailable')}</option>
            <option value="attention">{t('settings.enginesFilterAttention')}</option>
          </select>
        </div>
        <span className="engine-status-count" aria-live="off">
          {t('settings.enginesVisibleCount', { visible: visibleEngines.length, total: allEngines.length })}
        </span>
      </div>
      {visibleEngines.length === 0 ? (
        <div className="engine-status-empty" role="status" data-testid="engine-status-filter-empty">
          <p>{t('settings.enginesFilterNoResults')}</p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
            }}
          >
            {t('settings.enginesFilterClear')}
          </button>
        </div>
      ) : (
        <ul
          className="engine-status-list"
          aria-label={t('settings.enginesTitle')}
          data-testid="engine-status-list"
        >
      {visibleEngines.map((engine) => {
        // Engine kinds are internal identifiers; normalize them for stable,
        // selector-safe DOM ids without displaying paths or credentials.
        const safeId = engineStatusDomId(engine.kind);
        const titleId = 'engine-status-title-' + safeId;
        const toggleId = 'engine-status-toggle-' + safeId;
        const toggleLabelId = toggleId + '-label';
        const isRedetecting = redetectingKinds.has(engine.kind);
        // Serialize conflicting mutations for this row, while other engines remain independent.
        const isBusy = fullRedetecting || isRedetecting || pendingEngineKinds.has(engine.kind) || pendingCustomCliRemovalKinds.has(engine.kind) || customCliSaving;
        const statusClass =
          engine.status === 'available'
            ? 'done'
            : engine.status === 'unknown'
              ? 'approval'
              : 'failed';

        return (
          <li
            className="engine-status-card"
            key={engine.kind}
            data-testid={'engine-status-card-' + safeId}
          >
            <div className="engine-status-card__header">
              <div className="engine-status-card__identity">
                <h4 className="engine-status-card__title" id={titleId}>
                  {engine.label}
                </h4>
                
              </div>
              {/* Keep status available when navigating the card, but avoid
                  one live announcement per engine when a full scan updates many cards. */}
              <span
                className={'badge ' + statusClass + ' engine-status-badge'}
                role="status"
                aria-live="off"
              >
                {engineStatusText(engine)}
              </span>
            </div>

            <label className="engine-status-card__toggle" htmlFor={toggleId}>
              <input
                id={toggleId}
                type="checkbox"
                checked={engine.enabled}
                disabled={isBusy}
                aria-labelledby={titleId + ' ' + toggleLabelId}
                onChange={(e) => onToggle(engine.kind, e.target.checked)}
              />
              <span id={toggleLabelId}>{t('settings.enginesEnabled')}</span>
            </label>

            <div className="engine-status-card__details">
              <p className="engine-status-card__opt-in">
                {engine.enabled ? t('settings.enginesOptInOn') : t('settings.enginesOptInOff')}
              </p>
              {engine.binaryPath && (
                <p>{t('settings.enginesBinary', { path: engine.binaryPath })}</p>
              )}
              {engine.version && (
                <p>{t('settings.enginesVersion', { version: engine.version })}</p>
              )}
              {engine.account?.label && (
                <p>{t('settings.enginesAccount', { label: engine.account.label })}</p>
              )}
              {engine.status !== 'available' && (
                <p className="engine-status-card__reason" style={{ color: 'var(--warn-text)' }}>
                  {engineReasonText(engine)}
                </p>
              )}
            </div>

            <div className="engine-status-card__footer">
              <div className="engine-status-card__actions">
                <button
                  type="button"
                  className="btn secondary"
                  data-testid={'engine-redetect-' + safeId}
                  aria-label={`${t('settings.enginesRedetectOne')}: ${engine.label}`}
                  onClick={() => onRedetectOne(engine.kind)}
                  disabled={isBusy}
                  aria-busy={isRedetecting}
                >
                  {isRedetecting
                    ? t('settings.enginesRedetectingOne')
                    : t('settings.enginesRedetectOne')}
                </button>
                {engine.kind.startsWith('custom-acp:') && (
                  <>
                    <button
                      type="button"
                      className="btn secondary"
                      aria-label={`${t('settings.customCliEdit')}: ${engine.label}`}
                      onClick={() => onEditCustom(engine)}
                      disabled={isBusy}
                    >
                      {t('settings.customCliEdit')}
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      aria-label={`${t('settings.customCliRemove')}: ${engine.label}`}
                      onClick={() => onRemoveCustom(engine)}
                      disabled={isBusy}
                    >
                      {t('settings.customCliRemove')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </li>
        );
      })}
        </ul>
      )}
    </>
  );
}
