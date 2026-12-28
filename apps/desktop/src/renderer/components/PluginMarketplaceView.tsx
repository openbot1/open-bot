import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PermissionReviewView,
  PluginCatalogEntryView,
  PluginDependencyCheckView,
  PluginUpdateInfoView,
  QueuedPluginInstallView,
} from '../types';
import { useT } from '../i18n/useT';
import { safePluginMarketplaceErrorMessage } from './pluginMarketplaceErrorRedaction';
import { LatestMarketplaceRequest } from './pluginMarketplaceRequest';

/**
 * Plugin marketplace — browse installed plugins and installable
 * templates, with a permission review before installing.
 *
 * Data flows over IPC `plugin-marketplace:catalog` (installed plugins
 * + templates merged, installed wins) and `plugin-marketplace:review`
 * (core permission review: every declared permission with a risk
 * level; unknown permissions are high risk, never silently dropped).
 * Enable/disable uses the existing `plugins:toggle` IPC and install
 * from a template uses the existing `plugin-templates:apply` IPC, so
 * there is exactly one writer for plugin state.
 */

/** Call a window.openBot method by IPC channel, falling back to camelCase. */
async function callOpenBot<T>(channel: string, camel: string, ...args: unknown[]): Promise<T | null> {
  const api = window.openBot as unknown as Record<string, unknown>;
  const fn = api[channel] ?? api[camel];
  if (typeof fn !== 'function') return null;
  return (fn as (...a: unknown[]) => Promise<T>).apply(window.openBot, args);
}

function permLabel(t: (key: string, vars?: Record<string, string | number>) => string, permission: string): string {
  if (permission === 'fs') return t('pluginMarketplace.permFs');
  if (permission === 'shell') return t('pluginMarketplace.permShell');
  if (permission === 'network') return t('pluginMarketplace.permNetwork');
  if (permission === 'mcp') return t('pluginMarketplace.permMcp');
  return t('pluginMarketplace.permUnknown');
}

function riskLabel(t: (key: string, vars?: Record<string, string | number>) => string, risk: string): string {
  if (risk === 'high') return t('pluginMarketplace.riskHigh');
  if (risk === 'medium') return t('pluginMarketplace.riskMedium');
  return t('pluginMarketplace.riskLow');
}

type SourceFilter = 'all' | 'installed' | 'template';

interface Props {
  onBack: () => void;
}

export default function PluginMarketplaceView({ onBack }: Props) {
  const t = useT();
  const [entries, setEntries] = useState<PluginCatalogEntryView[]>([]);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [review, setReview] = useState<{ reviews: PermissionReviewView[]; risk: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const loadRequestRef = useRef(new LatestMarketplaceRequest());
  const reviewRequestRef = useRef(new LatestMarketplaceRequest());
  const actionRequestRef = useRef(new LatestMarketplaceRequest());
  // v1.03 (Team T6): updates, dependency checks, install queue.
  const [updates, setUpdates] = useState<PluginUpdateInfoView[]>([]);
  const [depChecks, setDepChecks] = useState<PluginDependencyCheckView[]>([]);
  const [queue, setQueue] = useState<QueuedPluginInstallView[]>([]);

  const load = useCallback(async () => {
    const request = loadRequestRef.current.begin();
    setLoading(true);
    setError(null);
    try {
      const [catalog, ups, deps, q] = await Promise.all([
        callOpenBot<PluginCatalogEntryView[]>(
          'plugin-marketplace:catalog',
          'listPluginMarketplaceCatalog',
        ),
        callOpenBot<PluginUpdateInfoView[]>('plugin-marketplace-v3:updates', 'listPluginUpdates'),
        callOpenBot<PluginDependencyCheckView[]>(
          'plugin-marketplace-v3:dependencies',
          'listPluginDependencyChecks',
        ),
        callOpenBot<QueuedPluginInstallView[]>('plugin-marketplace-v3:queue', 'listPluginInstallQueue'),
      ]);
      if (!loadRequestRef.current.isCurrent(request)) return;
      if (!catalog) {
        setError(t('pluginMarketplace.loadError'));
        return;
      }
      setEntries(catalog);
      if (ups) setUpdates(ups);
      if (deps) setDepChecks(deps);
      if (q) setQueue(q);
    } catch (err) {
      if (loadRequestRef.current.isCurrent(request)) {
        setError(safePluginMarketplaceErrorMessage(err, t('pluginMarketplace.loadError')));
      }
    } finally {
      if (loadRequestRef.current.isCurrent(request)) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadRequestRef.current.activate();
    reviewRequestRef.current.activate();
    actionRequestRef.current.activate();
    return () => {
      loadRequestRef.current.invalidate();
      reviewRequestRef.current.invalidate();
      actionRequestRef.current.invalidate();
    };
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = entries.find((e) => e.id === selectedId) ?? null;

  async function handleSelect(entry: PluginCatalogEntryView) {
    const request = reviewRequestRef.current.begin();
    setSelectedId(entry.id);
    setActionError(null);
    setReviewError(null);
    setReview(null);
    setReviewLoading(true);
    try {
      const result = await callOpenBot<{ reviews: PermissionReviewView[]; risk: string }>(
        'plugin-marketplace:review',
        'reviewPluginMarketplacePermissions',
        entry.permissions,
      );
      if (!reviewRequestRef.current.isCurrent(request)) return;
      if (!result) throw new Error(t('pluginMarketplace.loadError'));
      setReview(result);
      setReviewLoading(false);
    } catch (err) {
      if (!reviewRequestRef.current.isCurrent(request)) return;
      setReview(null);
      setReviewError(safePluginMarketplaceErrorMessage(err, t('pluginMarketplace.loadError')));
      setReviewLoading(false);
    }
  }

  async function handleToggle(entry: PluginCatalogEntryView) {
    const request = actionRequestRef.current.begin();
    setActionError(null);
    setNotice(null);
    setBusyId(entry.id);
    try {
      const result = await callOpenBot<{ id: string; enabled: boolean }>(
        'plugins:toggle',
        'togglePlugin',
        { id: entry.id, enabled: !(entry.enabled ?? false) },
      );
      if (!result) throw new Error(t('pluginMarketplace.toggleError'));
      if (!actionRequestRef.current.isCurrent(request)) return;
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, enabled: result.enabled } : e)));
    } catch (err) {
      if (actionRequestRef.current.isCurrent(request)) {
        setActionError(safePluginMarketplaceErrorMessage(err, t('pluginMarketplace.toggleError')));
      }
    } finally {
      if (actionRequestRef.current.isCurrent(request)) setBusyId(null);
    }
  }

  async function handleInstall(entry: PluginCatalogEntryView) {
    const request = actionRequestRef.current.begin();
    setActionError(null);
    setNotice(null);
    setBusyId(entry.id);
    try {
      const result = await callOpenBot<unknown>('plugin-templates:apply', 'applyPluginTemplate', {
        id: entry.id,
      });
      if (!result) throw new Error(t('pluginMarketplace.installError'));
      if (!actionRequestRef.current.isCurrent(request)) return;
      setNotice(t('plugin.installedOk', { name: entry.name }));
      await load();
    } catch (err) {
      if (actionRequestRef.current.isCurrent(request)) {
        setActionError(safePluginMarketplaceErrorMessage(err, t('pluginMarketplace.installError')));
      }
    } finally {
      if (actionRequestRef.current.isCurrent(request)) setBusyId(null);
    }
  }

  const filtered = entries.filter((entry) => {
    if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
    if (query.trim()) {
      const haystack = `${entry.name} ${entry.description} ${entry.id}`.toLowerCase();
      if (!query.trim().toLowerCase().split(/\s+/).every((word) => haystack.includes(word))) return false;
    }
    return true;
  });

  return (
    <div>
      <div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <button className="btn secondary" onClick={onBack}>
          {t('marketplace.back')}
        </button>
        <h2 style={{ margin: 0, flex: 1 }}>{t('pluginMarketplace.title')}</h2>
        <button className="btn secondary" onClick={() => void load()} disabled={loading}>
          {t('fleet.refresh')}
        </button>
      </div>
      <p style={{ color: '#666', marginTop: 4 }}>{t('pluginMarketplace.subtitle')}</p>

      <div
        className="plugin-security-warning"
        role="alert"
        data-testid="plugin-security-warning"
        style={{ border: '1px solid #c80', borderRadius: 8, padding: 12, margin: '12px 0' }}
      >
        <strong>{t('pluginMarketplace.securityWarningTitle')}</strong>
        <p style={{ margin: '4px 0 0' }}>{t('pluginMarketplace.securityWarningBody')}</p>
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('plugin.searchPlaceholder')}
          style={{ flex: 1, minWidth: 180 }}
        />
        <label>
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}>
            <option value="all">{t('botMarketplace.categoryAll')}</option>
            <option value="installed">{t('pluginMarketplace.installed')}</option>
            <option value="template">{t('pluginMarketplace.available')}</option>
          </select>
        </label>
      </div>

      {loading && <p>{t('marketplace.loading')}</p>}
      {error && <p role="alert" style={{ color: '#c00' }}>{error}</p>}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="plugin-marketplace-notice-status"
        style={{ color: '#080', margin: notice ? '1em 0' : 0 }}
      >
        {notice ?? ''}
      </p>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="plugin-marketplace-review-loading"
        style={{ margin: selected && reviewLoading ? '1em 0' : 0 }}
      >
        {selected && reviewLoading ? t('marketplace.loading') : ''}
      </p>
      {actionError && <p role="alert" data-testid="plugin-marketplace-action-error" style={{ color: '#c00' }}>{actionError}</p>}

      {!loading && !error && updates.some((u) => u.updateAvailable) && (
        <div style={{ border: '1px solid #c80', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <strong>{t('pluginMarketplace.updatesAvailable')}</strong>
          {updates
            .filter((u) => u.updateAvailable)
            .map((u) => (
              <div key={u.entryId} style={{ fontSize: 14, marginTop: 4 }}>
                {u.name}: v{u.installedVersion} → v{u.latestVersion}
              </div>
            ))}
        </div>
      )}

      {!loading && !error && depChecks.some((d) => !d.satisfied) && (
        <div style={{ border: '1px solid #c00', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <strong>{t('pluginMarketplace.missingDeps')}</strong>
          {depChecks
            .filter((d) => !d.satisfied)
            .map((d) => (
              <div key={d.entryId} style={{ fontSize: 14, marginTop: 4 }}>
                {d.entryId}: {t('pluginMarketplace.missingDepsDetail', { deps: d.missing.join(', ') })}
              </div>
            ))}
        </div>
      )}

      {!loading && !error && queue.filter((q) => q.status === 'queued' || q.status === 'installing').length > 0 && (
        <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <strong>{t('pluginMarketplace.installQueue')}</strong>
          {queue
            .filter((q) => q.status === 'queued' || q.status === 'installing')
            .map((q) => (
              <div key={q.id} style={{ fontSize: 14, marginTop: 4 }}>
                {q.pluginId} — {q.status}
                {q.error ? ` (${safePluginMarketplaceErrorMessage(q.error, t('pluginMarketplace.loadError'))})` : ''}
              </div>
            ))}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && <p>{t('pluginMarketplace.noResults')}</p>}
      {!loading &&
        !error &&
        filtered.map((entry) => (
          <div
            key={entry.id}
            style={{
              border: selectedId === entry.id ? '2px solid #888' : '1px solid #ddd',
              borderRadius: 8,
              padding: 12,
              marginBottom: 10,
            }}
          >
            <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <strong>{entry.name}</strong>
              <span style={{ color: '#666', fontSize: 13 }}>
                {t('pluginMarketplace.version', { version: entry.version })} ·{' '}
                {entry.source === 'installed' ? t('pluginMarketplace.installed') : t('pluginMarketplace.available')}
                {(() => {
                  const update = updates.find((u) => u.entryId === entry.id && u.updateAvailable);
                  return update
                    ? ` · ${t('pluginMarketplace.updateAvailableShort', { version: update.latestVersion })}`
                    : '';
                })()}
              </span>
            </div>
            <p style={{ margin: '4px 0', color: '#444' }}>{entry.description}</p>
            <div style={{ color: '#666', fontSize: 13 }}>
              {entry.author ? `${t('marketplace.author', { author: entry.author })} · ` : ''}
              {entry.source === 'installed'
                ? entry.enabled === true
                  ? t('pluginMarketplace.enabled')
                  : t('plugin.disabled')
                : entry.hasEntry
                  ? ''
                  : t('pluginMarketplace.noEntry')}
            </div>
            <div style={{ marginTop: 6, fontSize: 13 }}>
              {t('pluginMarketplace.permissions')}:{' '}
              {entry.permissions.length === 0
                ? '—'
                : entry.permissions.map((p) => permLabel(t, p)).join(', ')}
            </div>
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button
                className="btn secondary"
                type="button"
                data-testid={`plugin-marketplace-review-${entry.id}`}
                aria-expanded={selectedId === entry.id}
                aria-controls="plugin-marketplace-permission-review"
                aria-label={`${t('pluginMarketplace.permissions')}: ${entry.name}`}
                onClick={() => void handleSelect(entry)}
              >
                {t('pluginMarketplace.permissions')}
              </button>
              {entry.source === 'installed' ? (
                <button
                  className="btn secondary"
                  type="button"
                  data-testid={`plugin-marketplace-toggle-${entry.id}`}
                  disabled={busyId !== null}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleToggle(entry);
                  }}
                >
                  {entry.enabled ? t('pluginMarketplace.disable') : t('pluginMarketplace.enable')}
                </button>
              ) : (
                <button
                  className="btn"
                  type="button"
                  data-testid={`plugin-marketplace-install-${entry.id}`}
                  disabled={busyId !== null || !entry.hasEntry}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleInstall(entry);
                  }}
                >
                  {t('plugin.install')}
                </button>
              )}
            </div>
          </div>
        ))}

      <div
        id="plugin-marketplace-permission-review"
        role="region"
        aria-label={
          selected
            ? `${t('pluginMarketplace.permissions')}: ${selected.name}`
            : t('pluginMarketplace.permissionReview')
        }
        aria-busy={Boolean(selected && reviewLoading)}
        hidden={!selected}
        style={{ border: '1px solid #aaa', borderRadius: 8, padding: 12, marginTop: 4 }}
      >
        {selected && (
          <>

            {reviewError && <p role="alert" data-testid="plugin-marketplace-review-error" style={{ color: '#c00' }}>{reviewError}</p>}
            {review && (
              <>
                <strong>
                  {t('pluginMarketplace.permissionReview')} {selected.name}
                </strong>{' '}
                <span
                  style={{
                    fontSize: 13,
                    color: review.risk === 'high' ? '#c00' : review.risk === 'medium' ? '#c80' : '#080',
                  }}
                >
                  ({riskLabel(t, review.risk)})
                </span>
                {review.reviews.length === 0 && <p style={{ marginBottom: 0 }}>—</p>}
                {review.reviews.map((r) => (
                  <div key={r.permission} style={{ marginTop: 6, fontSize: 14 }}>
                    <strong>{permLabel(t, r.permission)}</strong> ·{' '}
                    <span style={{ color: r.risk === 'high' ? '#c00' : r.risk === 'medium' ? '#c80' : '#080' }}>
                      {riskLabel(t, r.risk)}
                    </span>
                    <div style={{ color: '#555', fontSize: 13 }}>{r.summary}</div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
