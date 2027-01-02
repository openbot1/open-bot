import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

test('TeamConfig snapshot writes are serialized and only apply while mounted', () => {
  for (const marker of [
    'const teamMutationInFlightRef = useRef(false);',
    'const beginTeamMutation = (): boolean => {',
    'if (!beginTeamMutation()) return;',
    'if (!actionMountedRef.current) return;',
    'finishTeamMutation();',
  ]) assert.ok(source.includes(marker), 'missing Team snapshot guard: ' + marker);
});

test('Workspace and service-account create/delete writes are guarded after unmount', () => {
  for (const marker of [
    "const isCurrent = beginAction('workspace-save');",
    "const isCurrent = beginAction('service-account-create');",
    "const isCurrent = beginAction('service-account-delete:' + account.id);",
    'if (!isCurrent()) return;',
    'if (isCurrent()) setBusy(null);',
  ]) assert.ok(source.includes(marker), 'missing Team auxiliary action guard: ' + marker);
});

test('Invalid member input cannot leak the serialized Team mutation lock', () => {
  const start = source.indexOf('const addMember = async () => {');
  const end = source.indexOf('const doRemoveMember', start);
  const body = source.slice(start, end);
  assert.ok(body.indexOf('if (!USER_ID_RE.test(userId))') < body.indexOf('if (!beginTeamMutation()) return;'));
  assert.ok(body.indexOf("if (!name)") < body.indexOf('if (!beginTeamMutation()) return;'));
});

test('Team bundle application serializes with TeamConfig writes and ignores stale UI completion', () => {
  const start = source.indexOf('const applyImport = async');
  const end = source.indexOf('const doImportTeam', start);
  const body = source.slice(start, end);
  assert.ok(body.includes('if (!beginTeamMutation()) {'));
  assert.ok(body.includes("setError(t('team.importError', { error: t('team.loadError') }))"));
  assert.ok(body.includes('if (!actionMountedRef.current) return;'));
  assert.ok(body.includes('finishTeamMutation();'));
  assert.ok(body.indexOf('if (!beginTeamMutation()) return;') < body.indexOf('importTeamApply'));
});

test('Team bundle picker completion is mounted and request-generation guarded', () => {
  const start = source.indexOf('const doImportTeam = async');
  const end = source.indexOf('// ---- v0.5:', start);
  const body = source.slice(start, end);
  assert.ok(body.includes("beginAction('portable-import-open')"));
  assert.ok(body.includes('if (!isCurrent()) return;'));
  assert.ok(body.includes('if (isCurrent()) setBusy(null);'));
});

test('Team auxiliary actions validate before creating a generation token', () => {
  const workspaceStart = source.indexOf('const saveWorkspace = async');
  const workspaceEnd = source.indexOf('const createServiceAccount', workspaceStart);
  const workspace = source.slice(workspaceStart, workspaceEnd);
  assert.ok(workspace.indexOf("if (!dir) return;") < workspace.indexOf("beginAction('workspace-save')"));
  const accountStart = source.indexOf('const createServiceAccount = async');
  const accountEnd = source.indexOf('const deleteServiceAccount', accountStart);
  const account = source.slice(accountStart, accountEnd);
  assert.ok(account.indexOf("if (!name)") < account.indexOf("beginAction('service-account-create')"));
});

test('Team export completion cannot update a removed view', () => {
  const start = source.indexOf('const doExportTeam = async');
  const end = source.indexOf('const applyImport', start);
  const body = source.slice(start, end);
  assert.ok(body.includes("beginAction('portable-export')"));
  assert.ok(body.includes('if (!isCurrent() || res.cancelled) return;'));
  assert.ok(body.includes('if (isCurrent()) setBusy(null);'));
});

test('Team write generations are invalidated on unmount', () => {
  assert.match(source, /actionMountedRef\.current = true;\s*return \(\) => \{\s*actionMountedRef\.current = false;\s*teamMutationInFlightRef\.current = false;\s*for \(const key of Object\.keys\(actionGenerationRef\.current\)\)/);
});
