/**
 * Desktop workspace manager integration (v1.15).
 *
 * Guards the main/preload/renderer contract: every privileged workspace
 * handler uses the trusted-window registration boundary, only safe JSON
 * descriptors cross IPC, and restoring requires an explicit snapshot id.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
const workspaceKeys = [
  'sidebar.workspaces',
  'workspace.eyebrow',
  'workspace.intro',
  'workspace.back',
  'workspace.refresh',
  'workspace.loading',
  'workspace.loadFailed',
  'workspace.snapshotLoadFailed',
  'workspace.createFailed',
  'workspace.snapshotFailed',
  'workspace.restoreFailed',
  'workspace.name',
  'workspace.createNamePlaceholder',
  'workspace.profile',
  'workspace.bot',
  'workspace.diskUsage',
  'workspace.files',
  'workspace.runs',
  'workspace.snapshots',
  'workspace.isolation',
  'workspace.isolated',
  'workspace.notIsolated',
  'workspace.isolationNotRun',
  'workspace.localExecIsolationUnavailable',
  'workspace.restoreSelect',
  'workspace.snapshotsEmpty',
  'workspace.restoreWarning',
  'workspace.restoreConfirm',
  'workspace.cancel',
  'workspace.resourceBudget',
  'workspace.statusActive',
  'workspace.statusDegraded',
  'workspace.statusDestroyed',
  'workspace.statusStopped',
];

test('workspace IPC uses the trusted main-window registration boundary', () => {
  const main = read('apps/desktop/src/main/main.ts');
  for (const channel of [
    'workspaces:list',
    'workspaces:create',
    'workspaces:snapshots:list',
    'workspaces:snapshots:create',
    'workspaces:snapshots:restore',
  ]) {
    assert.match(main, new RegExp(`registerMainWindowIpcHandler\\(\\s*['"]${channel}['"]`));
  }
  assert.match(main, /assertTrustedMainWindowIpcSender\(event, mainWindow, expectedMainRendererUrl\(\), channel\)/);
  assert.doesNotMatch(main, /ipcMain\.handle\(['"]workspaces:/);
});

test('workspace IPC returns safe status and snapshot views without host file paths', () => {
  const main = read('apps/desktop/src/main/main.ts');
  assert.match(main, /rootDir:\s*path\.join\(app\.getPath\('userData'\), 'agent-workspaces'\)/);
  assert.match(main, /manager\.list\(\)\.map\(\(meta\) => manager\.status\(meta\.id\)\)/);
  assert.match(main, /Unknown bot for workspace ownership/);
  assert.match(main, /Workspace name must be a string/);
  assert.match(main, /requireId\(payload\.botId, 'botId'\)/);
  assert.match(main, /Snapshot name must be a string/);
  assert.match(main, /Workspace backend must be local or container/);
  assert.doesNotMatch(main.slice(main.indexOf("'workspaces:list'"), main.indexOf("'bots:list'")), /filesDir|meta\.dir/);
});

test('preload and renderer declarations expose only the workspace lifecycle API', () => {
  const preload = read('apps/desktop/src/main/preload.ts');
  const globalTypes = read('apps/desktop/src/renderer/global.d.ts');
  const expected = [
    'listWorkspaces',
    'createWorkspace',
    'listWorkspaceSnapshots',
    'createWorkspaceSnapshot',
    'restoreWorkspaceSnapshot',
  ];
  for (const name of expected) {
    assert.match(preload, new RegExp(`\\b${name}:`));
    assert.match(globalTypes, new RegExp(`\\b${name}\\(`));
  }
  assert.match(preload, /contextBridge\.exposeInMainWorld\('openBot', openBot\)/);
});

test('workspace panel requires selecting and confirming the snapshot before restore', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  const main = read('apps/desktop/src/main/main.ts');
  assert.match(panel, /const \[selectedSnapshots, setSelectedSnapshots\] = useState/);
  assert.match(panel, /const selectedId = selectedSnapshots\[workspace\.id\] \?\? ''/);
  assert.match(panel, /<select[\s\S]*?value=\{selectedId\}/);
  assert.match(panel, /setSelectedSnapshots\(\(current\) => \(\{ \.\.\.current, \[workspace\.id\]: event\.target\.value \}\)\)/);
  assert.match(panel, /setRestoreTarget\(\{ workspaceId, snapshotId \}\)/);
  assert.match(panel, /onRestore\(restoreTarget\.workspaceId, restoreTarget\.snapshotId\)/);
  assert.match(panel, /workspace\.restoreWarning/);
  assert.doesNotMatch(panel, /window\.confirm|window\.prompt/);
  assert.match(main, /workspace\.restoreSnapshot\(snapshotId\)/);
});

test('workspace route is reachable from sidebar and app renders the connected panel', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  const sidebar = read('apps/desktop/src/renderer/components/Sidebar.tsx');
  assert.doesNotMatch(read('apps/desktop/src/renderer/components/WorkspacePanel.tsx'), /<main\b|<\/main>/);
  assert.match(read('apps/desktop/src/renderer/components/WorkspacePanel.tsx'), /<div className="main workspace-page">/);
    assert.match(app, /view === 'workspaces'/);
  assert.match(app, /window\.openBot\.listWorkspaces\(\)/);
  assert.match(app, /onOpenWorkspaces=\{\(\) => setView\('workspaces'\)\}/);
  assert.match(sidebar, /key: 'workspaces'.*onOpen: onOpenWorkspaces/);
});

test('workspace controls are localized in all six supported locales', () => {
  for (const locale of locales) {
    const data = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of workspaceKeys) {
      assert.equal(typeof data[key], 'string', `${locale} missing ${key}`);
      assert.ok(data[key].length > 0, `${locale} empty ${key}`);
    }
  }
});

test('workspace view uses shared theme tokens and responsive layout', () => {
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.workspace-page-header/);
  assert.match(css, /\.workspace-card/);
  assert.match(css, /var\(--bg-panel\)/);
  assert.match(css, /@media \(max-width: 700px\)/);
});

test('workspace IPC errors keep absolute host paths in the main process only', () => {
  const main = read('apps/desktop/src/main/main.ts');
  assert.ok(main.includes('function toWorkspaceIpcError(channel: string, error: unknown): Error'));
  assert.ok(main.includes('console.error('));
  assert.ok(main.includes('const pathSeparator = String.fromCharCode(92)'));
  assert.ok(main.includes("channel.startsWith('workspaces:')"));
  assert.ok(main.includes('Workspace operation failed. Check application logs for details.'));
  assert.match(main, /ipcMain\.handle\(channel, \(event, \.\.\.args\) =>/);
  assert.match(main, /const result = handler\(event, \.\.\.args\)/);
  assert.match(main, /Promise\.resolve\(result\)\.catch\(\(error\) => \{\s*throw toWorkspaceIpcError\(channel, error\);\s*\}\)/,
    'promise rejections must pass through the workspace IPC sanitizer');
  assert.match(main, /catch \(error\) \{\s*if \(channel\.startsWith\('workspaces:'\)\) throw toWorkspaceIpcError\(channel, error\)/,
    'synchronous errors must pass through the workspace IPC sanitizer');
});


test('workspace lifecycle badges translate backend status values', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  assert.match(panel, /WORKSPACE_STATUS_LABEL_KEYS: Record<WorkspaceSummaryView\['status'\], string>/);
  assert.match(panel, /\{t\(WORKSPACE_STATUS_LABEL_KEYS\[workspace\.status\]\)\}/);
});

test('local workspaces explain when isolated command execution is unavailable', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  assert.match(
    panel,
    /workspace\.backend === 'local' && workspace\.isolation !== null && !workspace\.isolation\.isolated/,
  );
  assert.match(panel, /data-testid="workspace-local-exec-isolation-warning"/);
  assert.match(panel, /role="note"/);
  assert.match(panel, /workspace\.localExecIsolationUnavailable/);
});
