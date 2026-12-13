import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

const HELPER = readFileSync(
  new URL('../apps/desktop/src/renderer/components/toolEventRedaction.ts', import.meta.url),
  'utf8',
);
const compiledHelper = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiledHelper).toString('base64')}`;
const { redactToolEventValue, REDACTED_TOOL_EVENT_VALUE } = await import(helperUrl);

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

test('TeamView load, mutation and portable-import errors sanitize credentials before display', () => {
  assert.ok(source.includes("import { redactToolEventValue } from './toolEventRedaction';"));
  for (const [fallback, count] of [
    ['team.loadError', 6],
    ['team.workspaceSaveError', 1],
    ['team.serviceAccountCreateError', 2],
  ]) {
    const expected = `setError(String(redactToolEventValue(e instanceof Error ? e.message : t('${fallback}'))));`;
    assert.equal(source.split(expected).length - 1, count, `${fallback} paths are redacted`);
  }
  const importError = "setError(t('team.importError', { error: String(redactToolEventValue(e instanceof Error ? e.message : t('team.loadError'))) }));";
  assert.equal(source.split(importError).length - 1, 2);
  assert.equal((source.match(/redactToolEventValue\(e instanceof Error \? e\.message/g) ?? []).length, 11);
  assert.doesNotMatch(source, /setError\(e instanceof Error \? e\.message/);
  assert.doesNotMatch(source, /error: e instanceof Error \? e\.message/);
  assert.match(source, /const actionInFlight = useRef\(false\)/);
  const messages = [
    'Team action failed: Bearer INLINE_TEAM_TOKEN',
    'Portable import rejected api_key=INLINE_TEAM_KEY',
    'https://user:INLINE_TEAM_PASSWORD@team.example/import',
    'AWS credential AKIAABCDEFGHIJKLMNOP',
    'private key: -----BEGIN PRIVATE KEY-----\\nINLINE_TEAM_PRIVATE_KEY\\n-----END PRIVATE KEY-----',
  ];
  for (const message of messages) {
    assert.equal(redactToolEventValue(message), REDACTED_TOOL_EVENT_VALUE, message);
  }
  const ordinary = 'The team could not be updated. Please try again.';
  assert.equal(redactToolEventValue(ordinary), ordinary);
});
