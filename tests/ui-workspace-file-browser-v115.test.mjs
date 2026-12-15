/**
 * Workspace Manager file browser (v1.15 follow-up).
 *
 * The UI may inspect bounded, workspace-relative file metadata only.
 * It cannot read file contents or submit arbitrary paths to main.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
const keys = [
  'workspace.filesBrowse',
  'workspace.filesHide',
  'workspace.fileBrowser',
  'workspace.filesRefresh',
  'workspace.filesLoading',
  'workspace.filesLoadFailed',
  'workspace.filesEmpty',
  'workspace.filesLimitNotice',
  'workspace.filesExpandFolder',
  'workspace.filesCollapseFolder',
];

test('workspace file listing IPC validates the workspace id and returns bounded relative metadata only', () => {
  const main = read('apps/desktop/src/main/main.ts');
  assert.match(main, /registerMainWindowIpcHandler\('workspaces:files:list'[\s\S]*?requireId\(payload\?\.workspaceId, 'workspaceId'\)[\s\S]*?\.listFiles\(\)/);
  const workspace = read('packages/core/src/workspace/workspace.ts');
  assert.match(workspace, /assertNoSymlinkComponents\(this.rootDir, path.join\(this.rootDir, id\), 'workspace directory'\)/);
  assert.ok(workspace.includes('fs.existsSync(workspaceDir)'));
  assert.match(workspace, /assertNoSymlinkComponents\(this.rootDir, backendFilesDir, 'workspace files directory'\)/);
  assert.ok(workspace.includes('fs.existsSync(backendOwnerDir)'));
  assert.match(workspace, /private validateMetaPaths\(meta: WorkspaceMeta, expectedId: string\)/);
  assert.ok(workspace.includes('const activeWorkspaceExecCounts = new Map<string, number>()'));
  assert.ok(workspace.includes('releaseSharedExec = acquireActiveExecFor(this.meta)'));
  assert.ok(workspace.includes('if (activeExecCountFor(this.meta) > 0)'));
  assert.ok(workspace.includes('if (activeExecCountFor(meta) > 0)'));
  assert.ok(workspace.includes("const profileName: unknown = meta.profile === undefined ? 'standard' : meta.profile"));
  assert.ok(workspace.includes("return meta.profile === undefined ? { ...meta, profile: 'standard' } : meta;"));
  assert.ok(workspace.includes('isValidTimestamp(meta.createdAt)'));
  assert.ok(workspace.includes('isNonNegativeSafeInteger(usage.runs)'));
  assert.ok(workspace.includes("['bwrap', 'unshare', 'sandbox-exec', 'none', 'vm'].includes(isolation.kind as string)"));
  assert.match(workspace, /meta\.id !== expectedId/);
  assert.match(workspace, /path\.resolve\(meta\.filesDir\) !== path\.resolve\(expectedFilesDir\)/);
  assert.match(workspace, /this\.validateMetaPaths\(readMetaFile\(metaPath\), id\)/);
  assert.ok(workspace.includes('workspace metadata must be a regular file'));
  assert.ok(workspace.includes('const stat = fs.lstatSync(metaPath)'));
  assert.ok(workspace.includes('if (!stat.isFile() || stat.isSymbolicLink())'));
  assert.match(workspace, /cannot safely fall back from/);
  assert.match(workspace, /listFiles\(relPath = '\.'\): WorkspaceEntry\[\]/);
  assert.ok(workspace.includes('const filesRootStat = fs.lstatSync(this.meta.filesDir)'));
  assert.ok(workspace.includes('const stat = fs.lstatSync(full);'));
  assert.ok(workspace.includes('if (stat.isSymbolicLink()) continue;'));
  assert.ok(workspace.includes('const directoryStat = fs.lstatSync(dir);'));
  assert.ok(workspace.includes('const directory = fs.opendirSync(dir)'));
  assert.ok(workspace.includes('const entry = directory.readSync()'));
  assert.ok(workspace.includes('MAX_WORKSPACE_LISTING_SCAN_ENTRIES = 10_000'));
  assert.ok(workspace.includes('scannedEntries > MAX_WORKSPACE_LISTING_SCAN_ENTRIES'));
  assert.ok(workspace.includes('directoryStat.isDirectory() || directoryStat.isSymbolicLink()'));
  assert.ok(workspace.includes('entry.isDirectory() && stat.isDirectory()'));
  assert.ok(workspace.includes('filesRootStat.isDirectory() || filesRootStat.isSymbolicLink()'));
  assert.match(workspace, /if \(out\.length >= 200\) return;/);
  assert.doesNotMatch(main, /workspaces:files:list'[\s\S]{0,500}readFile\(/);
});

test('workspace file listing is exposed through typed preload and renderer APIs, without raw IPC access', () => {
  const preload = read('apps/desktop/src/main/preload.ts');
  const rendererApi = read('apps/desktop/src/renderer/global.d.ts');
  assert.match(preload, /WorkspaceEntry,/);
  assert.match(preload, /listWorkspaceFiles: \(workspaceId: string\) => Promise<WorkspaceEntry\[\]>/);
  assert.match(preload, /listWorkspaceFiles: \(workspaceId\) => ipcRenderer\.invoke\('workspaces:files:list', \{ workspaceId \}\)/);
  assert.match(rendererApi, /listWorkspaceFiles\(workspaceId: string\): Promise<WorkspaceFileEntryView\[\]>/);
  assert.match(rendererApi, /WorkspaceFileEntryView,/);
});

test('Workspace Manager file browser has bounded, accessible, stale-safe read-only states', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  assert.match(panel, /const filesOpen = Boolean\(fileBrowserOpen\[workspace\.id\]\)/);
  assert.match(panel, /aria-expanded=\{filesOpen\}/);
  assert.match(panel, /aria-controls=\{\x60workspace-files-\$\{workspace\.id\}\x60\}/);
  assert.match(panel, /hidden=\{!filesOpen\}/);
  assert.match(panel, /const fileState = fileBrowserStates\[workspace\.id\]/);
  assert.match(panel, /aria-busy=\{fileState\.loading\}/);
  assert.match(panel, /fileBrowserRequests\.current\.get\(workspaceId\) !== requestId/);
  assert.match(panel, /entry\.relPath\.split\('\//);
  assert.match(panel, /entry\.kind === 'file' \? formatBytes\(entry\.sizeBytes\)/);
  assert.match(panel, /workspace-files-list/);
  assert.match(panel, /function isWorkspaceFileEntryVisible/);
  assert.ok(panel.includes('if (!expandedFolders[parentPath]) return false;'));
  assert.match(panel, /className="workspace-file-folder-toggle"/);
  assert.match(panel, /aria-expanded=\{folderExpanded\}/);
  assert.ok(panel.includes("t('workspace.filesExpandFolder')"));
  assert.ok(panel.includes("t('workspace.filesCollapseFolder')"));
  assert.ok(panel.includes('setExpandedWorkspaceFolders'));
  assert.ok(panel.includes('[entry.relPath]: !folderExpanded'));
  assert.ok(panel.includes('expandedFolders[parentPath]'));
  assert.ok(panel.includes('aria-label={`${folderExpanded ? t(\'workspace.filesCollapseFolder\')'));

  assert.match(panel, /visibleFileEntries = \[\.\.\.fileState\.entries\]\s*\.sort/);
  assert.ok(panel.includes('left.relPath.localeCompare('));
  assert.ok(panel.includes('right.relPath,'));
  assert.ok(panel.includes("'en',"));
  assert.ok(panel.includes('numeric: true, sensitivity: \'base\''));
  assert.ok(panel.includes('left.relPath < right.relPath ? -1 : left.relPath > right.relPath ? 1 : 0'));
  assert.doesNotMatch(panel, /readWorkspaceFile|deleteWorkspaceFile|writeWorkspaceFile/);
  const app = read('apps/desktop/src/renderer/App.tsx');
  assert.match(app, /onListFiles=\{\(workspaceId\) => window\.openBot\.listWorkspaceFiles\(workspaceId\)\}/);
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(css, /\.workspace-files-list\s*\{[^}]*max-height:\s*260px/s);
  assert.match(css, /\.workspace-file-row:hover/);
  assert.match(css, /\.workspace-file-folder-toggle:focus-visible/);
  assert.match(css, /\.workspace-file-dir \.workspace-file-folder-toggle/);
});

test('workspace file browser labels exist in every supported desktop locale', () => {
  for (const locale of locales) {
    const data = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    for (const key of keys) {
      assert.equal(typeof data[key], 'string', locale + ' missing ' + key);
      assert.ok(data[key].trim().length > 0, locale + ' empty ' + key);
    }
  }
});

test('workspace file listing sorts each directory before applying its 200-entry cap', () => {
  const workspace = read('packages/core/src/workspace/workspace.ts');
  const openDirectory = workspace.indexOf('const directory = fs.opendirSync(dir)');
  const readEntries = workspace.indexOf('const entry = directory.readSync()', openDirectory);
  const sortedEntries = workspace.indexOf('const sortedEntries = entries.sort(', readEntries);
  const iteration = workspace.indexOf('for (const entry of sortedEntries)', sortedEntries);
  const cap = workspace.indexOf('if (out.length >= 200) return;', iteration);
  assert.ok(sortedEntries >= 0, 'directory entries must be sorted at the core boundary');
  assert.ok(iteration > sortedEntries, 'the sorted result must be traversed');
  assert.ok(cap > iteration, 'the 200-entry cap must apply after sorting');
  assert.ok(workspace.includes('left.name.localeCompare('));
  assert.ok(workspace.includes(
    'return naturalOrder || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0);',
  ));
});


test('workspace panel leaves the single application main landmark to the app shell', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  assert.match(panel, /<div className="main workspace-page">/);
  assert.doesNotMatch(panel, /<main\b/);
});
