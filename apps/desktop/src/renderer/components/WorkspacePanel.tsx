import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '../i18n/useT';
import type { WorkspaceFileEntryView, WorkspaceSnapshotView, WorkspaceSummaryView } from '../types';

function isWorkspaceFileEntryVisible(
  entry: WorkspaceFileEntryView,
  expandedFolders: Record<string, boolean>,
): boolean {
  const segments = entry.relPath.split('/');
  for (let depth = 1; depth < segments.length; depth += 1) {
    const parentPath = segments.slice(0, depth).join('/');
    if (!expandedFolders[parentPath]) return false;
  }
  return true;
}

export interface WorkspacePanelProps {
  workspaces: WorkspaceSummaryView[];
  snapshotsByWorkspace: Record<string, WorkspaceSnapshotView[]>;
  loading: boolean;
  busy: boolean;
  error: string;
  onBack: () => void;
  onRefresh: () => void;
  onCreate: (backend: 'local' | 'container', name: string) => Promise<boolean>;
  onSnapshot: (workspaceId: string) => void;
  onRestore: (workspaceId: string, snapshotId: string) => void;
  onListFiles: (workspaceId: string) => Promise<WorkspaceFileEntryView[]>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${Math.round(bytes)} B`;
}

const WORKSPACE_STATUS_LABEL_KEYS: Record<WorkspaceSummaryView['status'], string> = {
  active: 'workspace.statusActive',
  degraded: 'workspace.statusDegraded',
  stopped: 'workspace.statusStopped',
  destroyed: 'workspace.statusDestroyed',
};

function normalizeWorkspaceSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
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
  onListFiles,
}: WorkspacePanelProps) {
  const t = useT();
  const searchInputId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [name, setName] = useState('');
  const nameEditGenerationRef = useRef(0);
  const [selectedSnapshots, setSelectedSnapshots] = useState<Record<string, string>>({});
  const [restoreTarget, setRestoreTarget] = useState<{ workspaceId: string; snapshotId: string } | null>(null);
  const [fileBrowserOpen, setFileBrowserOpen] = useState<Record<string, boolean>>({});
  const [expandedWorkspaceFolders, setExpandedWorkspaceFolders] = useState<Record<string, Record<string, boolean>>>({});
  const [fileBrowserStates, setFileBrowserStates] = useState<Record<string, {
    entries: WorkspaceFileEntryView[];
    loading: boolean;
    error: string;
  }>>({});
  const fileBrowserRequests = useRef(new Map<string, number>());

  useEffect(() => () => {
    for (const [workspaceId, requestId] of fileBrowserRequests.current) {
      fileBrowserRequests.current.set(workspaceId, requestId + 1);
    }
  }, []);

  const loadWorkspaceFiles = async (workspaceId: string): Promise<void> => {
    const requestId = (fileBrowserRequests.current.get(workspaceId) ?? 0) + 1;
    fileBrowserRequests.current.set(workspaceId, requestId);
    setFileBrowserStates((current) => ({
      ...current,
      [workspaceId]: {
        entries: current[workspaceId]?.entries ?? [],
        loading: true,
        error: '',
      },
    }));
    try {
      const entries = await onListFiles(workspaceId);
      if (fileBrowserRequests.current.get(workspaceId) !== requestId) return;
      setFileBrowserStates((current) => ({
        ...current,
        [workspaceId]: { entries, loading: false, error: '' },
      }));
    } catch {
      if (fileBrowserRequests.current.get(workspaceId) !== requestId) return;
      setFileBrowserStates((current) => ({
        ...current,
        [workspaceId]: {
          entries: current[workspaceId]?.entries ?? [],
          loading: false,
          error: t('workspace.filesLoadFailed'),
        },
      }));
    }
  };

  const toggleWorkspaceFiles = (workspaceId: string): void => {
    const willOpen = !fileBrowserOpen[workspaceId];
    setFileBrowserOpen((current) => ({ ...current, [workspaceId]: willOpen }));
    if (willOpen) {
      void loadWorkspaceFiles(workspaceId);
    } else {
      fileBrowserRequests.current.set(workspaceId, (fileBrowserRequests.current.get(workspaceId) ?? 0) + 1);
    }
  };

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

  const searchTokens = normalizeWorkspaceSearchText(searchQuery).trim().split(/\s+/).filter(Boolean);
  const filteredWorkspaces = searchTokens.length === 0
    ? workspaces
    : workspaces.filter((workspace) => {
      const searchable = normalizeWorkspaceSearchText([
        workspace.name,
        workspace.id,
        workspace.backend === 'container' ? t('workspace.backendContainer') : t('workspace.backendLocal'),
        workspace.status,
        t(WORKSPACE_STATUS_LABEL_KEYS[workspace.status]),
        workspace.profile,
        workspace.botId ?? '',
        workspace.degradedReason ?? '',
        workspace.isolation?.kind ?? '',
        workspace.isolation?.detail ?? '',
      ].join(' '));
      return searchTokens.every((token) => searchable.includes(token));
    });

  const createWorkspace = async (backend: 'local' | 'container'): Promise<void> => {
    const submittedName = name;
    const editGeneration = nameEditGenerationRef.current;
    const created = await onCreate(backend, submittedName);
    // Clear only if the user has not edited the field since this request began.
    // A generation counter also preserves a deliberately re-entered identical name.
    if (created && nameEditGenerationRef.current === editGeneration) {
      setName('');
    }
  };

  return (
    <div className="main workspace-page">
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
            onChange={(event) => {
              nameEditGenerationRef.current += 1;
              setName(event.target.value);
            }}
            maxLength={80}
            placeholder={t('workspace.createNamePlaceholder')}
            aria-label={t('workspace.name')}
          />
        </label>
        <div className="workspace-create-actions">
          <button className="btn" type="button" disabled={busy} onClick={() => void createWorkspace('local')}>
            {t('workspace.create')} · {t('workspace.backendLocal')}
          </button>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void createWorkspace('container')}>
            {t('workspace.create')} · {t('workspace.backendContainer')}
          </button>
        </div>
      </section>

      {workspaces.length > 0 ? (
        <section className="workspace-search-panel" aria-label={t('workspace.searchLabel')}>
          <label htmlFor={searchInputId}>{t('workspace.searchLabel')}</label>
          <div className="workspace-search-controls">
            <input
              id={searchInputId}
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('workspace.searchPlaceholder')}
              aria-controls="workspace-grid"
              data-testid="workspace-search"
            />
            {searchQuery.length > 0 ? (
              <button
                className="btn secondary workspace-search-clear"
                type="button"
                aria-label={t('workspace.searchClear')}
                data-testid="workspace-search-clear"
                onClick={() => setSearchQuery('')}
              >
                {t('workspace.searchClear')}
              </button>
            ) : null}
          </div>
          <p className="workspace-search-results" role="status" aria-live="polite" aria-atomic="true">
            {t('workspace.searchResults', { count: filteredWorkspaces.length, total: workspaces.length })}
          </p>
        </section>
      ) : null}

      {error ? <p className="workspace-error" role="alert">{error}</p> : null}
      <div className="workspace-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {loading ? t('workspace.loading') : busy ? t('workspace.operationInProgress') : ''}
      </div>
      {loading || busy ? (
        <p className="workspace-empty" aria-hidden="true">
          {loading ? t('workspace.loading') : t('workspace.operationInProgress')}
        </p>
      ) : null}
      {!loading && !busy && workspaces.length === 0 ? <p className="workspace-empty">{t('workspace.empty')}</p> : null}
      {!loading && !busy && workspaces.length > 0 && filteredWorkspaces.length === 0 ? (
        <p className="workspace-empty" data-testid="workspace-search-empty">{t('workspace.searchEmpty')}</p>
      ) : null}

      <section id="workspace-grid" className="workspace-grid" aria-label={t('workspace.title')} aria-busy={loading || busy}>
        {filteredWorkspaces.map((workspace) => {
          const snapshots = snapshotsByWorkspace[workspace.id] ?? [];
          const selectedId = selectedSnapshots[workspace.id] ?? '';
          const restoringThis = restoreTarget?.workspaceId === workspace.id;
          const filesOpen = Boolean(fileBrowserOpen[workspace.id]);
          const fileState = fileBrowserStates[workspace.id] ?? { entries: [], loading: false, error: '' };
          const expandedFolders = expandedWorkspaceFolders[workspace.id] ?? {};
          const visibleFileEntries = [...fileState.entries]
            .sort((left, right) => {
              const naturalOrder = left.relPath.localeCompare(
                right.relPath,
                'en',
                { numeric: true, sensitivity: 'base' },
              );
              return naturalOrder || (
                left.relPath < right.relPath ? -1 : left.relPath > right.relPath ? 1 : 0
              );
            })
            .filter((entry) => isWorkspaceFileEntryVisible(entry, expandedFolders));
          return (
            <article className="workspace-card" key={workspace.id} data-testid={`workspace-card-${workspace.id}`}>
              <div className="workspace-card-heading">
                <div className="workspace-card-title">
                  <h2>{workspace.name}</h2>
                  <p>{workspace.id}</p>
                </div>
                <span className={`workspace-status workspace-status-${workspace.status}`}>{t(WORKSPACE_STATUS_LABEL_KEYS[workspace.status])}</span>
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
              {workspace.backend === 'local' && workspace.isolation !== null && !workspace.isolation.isolated ? (
                <p
                  className="workspace-warning"
                  data-testid="workspace-local-exec-isolation-warning"
                  role="note"
                >
                  {t('workspace.localExecIsolationUnavailable')}
                </p>
              ) : null}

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

              <section className="workspace-file-browser">
                <button
                  className="btn secondary workspace-files-toggle"
                  type="button"
                  aria-expanded={filesOpen}
                  aria-controls={`workspace-files-${workspace.id}`}
                  onClick={() => toggleWorkspaceFiles(workspace.id)}
                >
                  {filesOpen ? t('workspace.filesHide') : t('workspace.filesBrowse')}
                </button>
                <section
                  id={`workspace-files-${workspace.id}`}
                  className="workspace-files-panel"
                  aria-label={t('workspace.fileBrowser')}
                  aria-busy={fileState.loading}
                  hidden={!filesOpen}
                >
                  <div className="workspace-files-heading">
                    <h3>{t('workspace.fileBrowser')}</h3>
                    <button
                      className="btn secondary"
                      type="button"
                      disabled={fileState.loading}
                      onClick={() => void loadWorkspaceFiles(workspace.id)}
                    >
                      {t('workspace.filesRefresh')}
                    </button>
                  </div>
                  <p className="workspace-files-limit">{t('workspace.filesLimitNotice')}</p>
                  {fileState.loading ? <p className="workspace-hint" role="status">{t('workspace.filesLoading')}</p> : null}
                  {fileState.error ? <p className="workspace-error" role="alert">{fileState.error}</p> : null}
                  {!fileState.loading && !fileState.error && fileState.entries.length === 0 ? (
                    <p className="workspace-hint">{t('workspace.filesEmpty')}</p>
                  ) : null}
                  {fileState.entries.length > 0 ? (
                    <ul className="workspace-files-list" aria-label={t('workspace.fileBrowser')}>
                      {visibleFileEntries.map((entry) => {
                        const depth = Math.min(12, Math.max(0, entry.relPath.split('/').length - 1));
                        const folderExpanded = Boolean(expandedFolders[entry.relPath]);
                        return (
                          <li
                            className={`workspace-file-row workspace-file-${entry.kind}`}
                            key={entry.relPath}
                            data-testid={`workspace-file-${entry.relPath}`}
                            style={{ paddingInlineStart: `${10 + depth * 14}px` }}
                          >
                            {entry.kind === 'dir' ? (
                              <button
                                className="workspace-file-folder-toggle"
                                type="button"
                                aria-expanded={folderExpanded}
                                aria-label={`${folderExpanded ? t('workspace.filesCollapseFolder') : t('workspace.filesExpandFolder')} ${entry.name}`}
                                onClick={() => setExpandedWorkspaceFolders((current) => ({
                                  ...current,
                                  [workspace.id]: {
                                    ...(current[workspace.id] ?? {}),
                                    [entry.relPath]: !folderExpanded,
                                  },
                                }))}
                              >
                                <span aria-hidden="true">{folderExpanded ? '▾' : '▸'}</span>
                              </button>
                            ) : (
                              <span className="workspace-file-kind" aria-hidden="true">·</span>
                            )}
                            <span className="workspace-file-name" title={entry.name}>{entry.name}</span>
                            <span className="workspace-file-meta">
                              {entry.kind === 'file' ? formatBytes(entry.sizeBytes) : ''}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </section>
              </section>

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
    </div>
  );
}
