import { useState } from 'react';
import { useT } from '../i18n/useT';
import type { WorkspaceSnapshotView, WorkspaceSummaryView } from '../types';

export interface WorkspacePanelProps {
  workspaces: WorkspaceSummaryView[];
  snapshotsByWorkspace: Record<string, WorkspaceSnapshotView[]>;
  loading: boolean;
  busy: boolean;
  error: string;
  onBack: () => void;
  onRefresh: () => void;
  onCreate: (backend: 'local' | 'container', name: string) => void;
  onSnapshot: (workspaceId: string) => void;
  onRestore: (workspaceId: string, snapshotId: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${Math.round(bytes)} B`;
}

export default function WorkspacePanel({
  workspaces,
  snapshotsByWorkspace,
  loading,
  busy,
  error,
  onBack,
  onRefresh,
  onCreate,
  onSnapshot,
  onRestore,
}: WorkspacePanelProps) {
  const t = useT();
  const [name, setName] = useState('');
  const [selectedSnapshots, setSelectedSnapshots] = useState<Record<string, string>>({});
  const [restoreTarget, setRestoreTarget] = useState<{ workspaceId: string; snapshotId: string } | null>(null);

  const requestRestore = (workspaceId: string) => {
    const snapshotId = selectedSnapshots[workspaceId];
    if (!snapshotId) return;
    setRestoreTarget({ workspaceId, snapshotId });
  };

  const confirmRestore = () => {
    if (!restoreTarget) return;
    onRestore(restoreTarget.workspaceId, restoreTarget.snapshotId);
    setRestoreTarget(null);
  };

  return (
    <main className="main workspace-page">
      <header className="workspace-page-header">
        <div>
          <p className="workspace-eyebrow">{t('workspace.eyebrow')}</p>
          <h1>{t('workspace.title')}</h1>
          <p className="workspace-intro">{t('workspace.intro')}</p>
        </div>
        <div className="workspace-header-actions">
          <button className="btn secondary" type="button" onClick={onBack}>{t('workspace.back')}</button>
          <button className="btn secondary" type="button" onClick={onRefresh} disabled={loading || busy}>
            {loading ? t('workspace.loading') : t('workspace.refresh')}
          </button>
        </div>
      </header>

      <section className="workspace-create-panel" aria-label={t('workspace.create')}>
        <label className="workspace-name-field">
          <span>{t('workspace.name')}</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            placeholder={t('workspace.createNamePlaceholder')}
            aria-label={t('workspace.name')}
          />
        </label>
        <div className="workspace-create-actions">
          <button className="btn" type="button" disabled={busy} onClick={() => { onCreate('local', name); setName(''); }}>
            {t('workspace.create')} · {t('workspace.backendLocal')}
          </button>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => { onCreate('container', name); setName(''); }}>
            {t('workspace.create')} · {t('workspace.backendContainer')}
          </button>
        </div>
      </section>

      {error ? <p className="workspace-error" role="alert">{error}</p> : null}
      <div className="workspace-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {loading ? t('workspace.loading') : busy ? t('workspace.operationInProgress') : ''}
      </div>
      {loading || busy ? (
        <p className="workspace-empty" aria-hidden="true">
          {loading ? t('workspace.loading') : t('workspace.operationInProgress')}
        </p>
      ) : null}
      {!loading && workspaces.length === 0 ? <p className="workspace-empty">{t('workspace.empty')}</p> : null}

      <section className="workspace-grid" aria-label={t('workspace.title')} aria-busy={loading || busy}>
        {workspaces.map((workspace) => {
          const snapshots = snapshotsByWorkspace[workspace.id] ?? [];
          const selectedId = selectedSnapshots[workspace.id] ?? '';
          const restoringThis = restoreTarget?.workspaceId === workspace.id;
          return (
            <article className="workspace-card" key={workspace.id} data-testid={`workspace-card-${workspace.id}`}>
              <div className="workspace-card-heading">
                <div className="workspace-card-title">
                  <h2>{workspace.name}</h2>
                  <p>{workspace.id}</p>
                </div>
                <span className={`workspace-status workspace-status-${workspace.status}`}>{workspace.status}</span>
              </div>

              <div className="workspace-card-meta">
                <span>{workspace.backend === 'container' ? t('workspace.backendContainer') : t('workspace.backendLocal')}</span>
                <span>{t('workspace.profile')}: {workspace.profile}</span>
                {workspace.botId ? <span>{t('workspace.bot')}: {workspace.botId}</span> : null}
              </div>

              {workspace.status === 'degraded' && workspace.degradedReason ? (
                <p className="workspace-warning">{t('workspace.containerUnavailable')} {workspace.degradedReason}</p>
              ) : null}

              <div className="workspace-metrics">
                <div>
                  <span>{t('workspace.diskUsage')}</span>
                  <strong>{formatBytes(workspace.usage.diskBytes)} / {formatBytes(workspace.quota.diskBytes)}</strong>
                </div>
                <div>
                  <span>{t('workspace.files')}</span>
                  <strong>{workspace.usage.fileCount.toLocaleString()}</strong>
                </div>
                <div>
                  <span>{t('workspace.runs')}</span>
                  <strong>{workspace.usage.runs.toLocaleString()}</strong>
                </div>
                <div>
                  <span>{t('workspace.snapshots')}</span>
                  <strong>{workspace.snapshotCount.toLocaleString()}</strong>
                </div>
              </div>

              <p className="workspace-isolation">
                <span>{t('workspace.resourceBudget')}: </span>
                {workspace.quota.cpuCores} CPU · {formatBytes(workspace.quota.ramBytes)} RAM
              </p>
              <p className="workspace-isolation">
                <span>{t('workspace.isolation')}: </span>
                {workspace.isolation
                  ? `${workspace.isolation.kind} · ${workspace.isolation.isolated ? t('workspace.isolated') : t('workspace.notIsolated')} — ${workspace.isolation.detail}`
                  : t('workspace.isolationNotRun')}
              </p>

              <div className="workspace-card-actions">
                <button className="btn secondary" type="button" disabled={busy} onClick={() => onSnapshot(workspace.id)}>
                  {t('workspace.snapshotCreate')}
                </button>
                <label className="workspace-snapshot-select">
                  <span>{t('workspace.snapshot')}</span>
                  <select
                    value={selectedId}
                    onChange={(event) => setSelectedSnapshots((current) => ({ ...current, [workspace.id]: event.target.value }))}
                    disabled={snapshots.length === 0 || busy}
                  >
                    <option value="">{t('workspace.restoreSelect')}</option>
                    {snapshots.map((snapshot) => (
                      <option key={snapshot.id} value={snapshot.id}>
                        {snapshot.name} · {new Date(snapshot.createdAt).toLocaleString()} · {snapshot.fileCount} {t('workspace.files')}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn secondary"
                  type="button"
                  disabled={!selectedId || busy}
                  onClick={() => requestRestore(workspace.id)}
                >
                  {t('workspace.snapshotRestore')}
                </button>
              </div>

              {snapshots.length === 0 ? <p className="workspace-hint">{t('workspace.snapshotsEmpty')}</p> : null}
              {restoringThis ? (
                <div className="workspace-restore-confirm" role="group" aria-label={t('workspace.restoreConfirm')}>
                  <p>{t('workspace.restoreWarning')}</p>
                  <div>
                    <button className="btn" type="button" disabled={busy} onClick={confirmRestore}>{t('workspace.restoreConfirm')}</button>
                    <button className="btn secondary" type="button" onClick={() => setRestoreTarget(null)}>{t('workspace.cancel')}</button>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </section>
    </main>
  );
}
