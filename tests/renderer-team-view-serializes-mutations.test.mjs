import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

test('TeamView mutations share one synchronous in-flight guard', () => {
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  assert.match(source, /const beginTeamAction = \(name: string\): boolean => \{/);
  assert.match(source, /if \(!mountedRef\.current \|\| actionInFlight\.current\) return false;/);
  assert.match(source, /const finishTeamAction = \(\) => \{/);
});

test('TeamView membership, role, sharing, workspace, service-account and export actions use the shared lock', () => {
  const names = ['addMember','doRemoveMember','changeRole','share','unshare','doExportTeam','applyImport','doImportTeam','saveWorkspace','createServiceAccount','doDeleteServiceAccount'];
  for (const name of names) {
    const start = source.indexOf(`const ${name} = async`);
    assert.ok(start >= 0, `expected ${name}`);
    const next = source.indexOf('\n  const ', start + 10);
    const handler = source.slice(start, next < 0 ? source.indexOf('\n\n  if (loading)', start) : next);
    assert.match(handler, /beginTeamAction\(/);
    assert.match(handler, /finishTeamAction\(\)/);
  }
});

test('TeamView file import transfers ownership of the shared lock into applyImport', () => {
  assert.match(source, /await applyImport\(res\.bundle, false, true\)/);
  assert.match(source, /lockAlreadyHeld = false/);
  assert.match(source, /if \(!lockAlreadyHeld\) finishTeamAction\(\)/);
});

test('TeamView mutation results and notices are guarded after unmount', () => {
  assert.match(source, /if \(!mountedRef\.current\) return;/);
  assert.match(source, /if \(mountedRef\.current\) setError/);
  assert.match(source, /if \(mountedRef\.current\) setBusy\(null\)/);
});

test('TeamView action buttons all respect the global busy slot', () => {
  assert.match(source, /disabled=\{busy !== null/);
  assert.match(source, /disabled=\{busy !== null \|\| !workspaceDir\.trim\(\)\}/);
  assert.doesNotMatch(source, /disabled=\{busy ===/);
});

test('TeamView nested portable import reuses the lock already acquired by file selection', () => {
  assert.match(source, /const applyImport = async \(bundle: TeamBundleView, overwrite: boolean, lockAlreadyHeld = false\)/);
  assert.match(source, /await applyImport\(res\.bundle, false, true\)/);
  assert.match(source, /if \(!lockAlreadyHeld\) finishTeamAction\(\)/);
});
