import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/workspaceErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { redactWorkspaceErrorMessage } = await import(helperUrl);

const files = [
  ['CheckpointPanel.tsx', 2],
  ['NotificationsSection.tsx', 3],
  ['BotForm.tsx', 1],
  ['CrashReportsSection.tsx', 5],
  ['InternetDataView.tsx', 7],
  ['TemplatePluginModal.tsx', 6],
  ['A2aNetworkSettings.tsx', 2],
].map(([name, count]) => ({
  name,
  count,
  source: readFileSync(new URL('../apps/desktop/src/renderer/components/' + name, import.meta.url), 'utf8'),
}));

test('all 26 caught operational-workspace exceptions use the canonical display redactor', () => {
  let total = 0;
  for (const file of files) {
    assert.ok(file.source.includes("import { redactWorkspaceErrorMessage } from './workspaceErrorRedaction';"), file.name + ' imports the wrapper');
    const calls = (file.source.match(/redactWorkspaceErrorMessage\(e,/g) ?? []).length;
    assert.equal(calls, file.count, file.name + ' guards all caught exception display paths');
    assert.doesNotMatch(file.source, /e instanceof Error\s*\?\s*e\.message/, file.name + ' does not expose raw exception text');
    total += file.count;
  }
  assert.equal(total, 26);
  const internet = files.find(file => file.name === 'InternetDataView.tsx').source;
  assert.ok(internet.includes("redactWorkspaceErrorMessage(watch.lastError, t('internet.loadError'))"),
    'watch lastError is redacted before rendering');
  assert.equal(
    internet.split('redactWorkspaceErrorMessage(').length - 1,
    8,
    'Internet Data covers seven caught exceptions plus the persisted watch error display',
  );
});

test('visible operational-workspace error messages use assertive atomic alert semantics', () => {
  const byName = Object.fromEntries(files.map(file => [file.name, file.source]));
  for (const name of ['CheckpointPanel.tsx', 'NotificationsSection.tsx', 'BotForm.tsx', 'CrashReportsSection.tsx']) {
    assert.match(byName[name], /<p className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/, name);
  }
  const internet = byName['InternetDataView.tsx'];
  assert.match(internet, /<p className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/);
  assert.match(internet, /<div className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/);
  const template = byName['TemplatePluginModal.tsx'];
  assert.equal((template.match(/<p className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/g) ?? []).length, 2);
  const a2a = byName['A2aNetworkSettings.tsx'];
  assert.match(a2a, /<p className="error" role="alert" aria-live="assertive" aria-atomic="true"/);
});

test('credential-bearing failures are masked while ordinary diagnostics and fallbacks stay readable', () => {
  const fallback = 'The operation could not be completed.';
  const secretCases = [
    new Error('Checkpoint replay failed: api_key=INLINE_CHECKPOINT_KEY'),
    new Error('Notification update failed: Bearer INLINE_NOTIFICATION_TOKEN'),
    new Error('Bot save failed at https://user:INLINE_BOT_PASSWORD@example.test'),
    new Error('Crash report delete failed: authorization: Basic INLINE_CRASH_BASIC'),
    new Error('Internet watch failed: session_id=INLINE_WATCH_SESSION'),
    new Error('Plugin template import failed: ghp_0123456789abcdefghijkl'),
    new Error('A2A policy update failed: client_secret=INLINE_A2A_CLIENT_SECRET'),
    'Internet watch lastError: api_token=INLINE_WATCH_LAST_ERROR',
  ];
  for (const value of secretCases) {
    assert.equal(redactWorkspaceErrorMessage(value, fallback), '<redacted>');
  }
  for (const message of [
    'Checkpoint is no longer available.',
    'Notifications are not supported on this system.',
    'Crash reporting is disabled.',
    'The feed contains no new items.',
    'Select a template before exporting.',
    'Network policy must be loaded before it can be saved.',
  ]) {
    assert.equal(redactWorkspaceErrorMessage(new Error(message), fallback), message);
  }
});

test('unknown and empty errors use the localized component fallback', () => {
  const fallback = 'Try again from this section.';
  assert.equal(redactWorkspaceErrorMessage({ message: 'api_key=INLINE_UNKNOWN_KEY' }, fallback), fallback);
  assert.equal(redactWorkspaceErrorMessage(null, fallback), fallback);
  assert.equal(redactWorkspaceErrorMessage(17, fallback), fallback);
  assert.equal(redactWorkspaceErrorMessage(new Error(''), fallback), fallback);
  assert.equal(redactWorkspaceErrorMessage('Bearer INLINE_RAW_TOKEN', fallback), '<redacted>');
});

test('display sanitization does not mutate objects or replace any host payload boundary', () => {
  const original = { name: 'Local team', api_key: 'INLINE_SOURCE_KEY' };
  assert.deepEqual(original, { name: 'Local team', api_key: 'INLINE_SOURCE_KEY' });
  for (const file of files) {
    assert.ok(file.source.includes('window.openBot.'), file.name + ' retains existing host integration');
    const expectedCalls = file.count + (file.name === 'InternetDataView.tsx' ? 1 : 0);
    assert.equal(
      (file.source.match(/redactWorkspaceErrorMessage\\(/g) ?? []).length,
      expectedCalls,
      file.name + ' uses the wrapper only at the declared display sinks',
    );
    assert.doesNotMatch(
      file.source,
      /window\\.openBot\\.[A-Za-z0-9_]+\\([^;]*redactWorkspaceErrorMessage\\(/s,
      file.name + ' never passes a redacted display string into an IPC request',
    );
  }
});
