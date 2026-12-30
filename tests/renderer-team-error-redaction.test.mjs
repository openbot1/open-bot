import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/teamErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
  safeTeamErrorMessage,
} = await import(helperUrl);

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TeamView.tsx', import.meta.url),
  'utf8',
);

test('all TeamView exception and import-failure display paths use the canonical redactor', () => {
  assert.ok(source.includes("import { safeTeamErrorMessage } from './teamErrorRedaction';"));
  assert.equal((source.match(/setError\(safeTeamErrorMessage\(e, t\('/g) ?? []).length, 9);
  assert.equal((source.match(/safeTeamErrorMessage\(e, t\('team\.loadError'\)\)/g) ?? []).length, 8);
  assert.ok(source.includes('safeTeamErrorMessage(res.failures.join('));
  assert.doesNotMatch(source, /e instanceof Error\s*\?\s*e\.message/);
  assert.doesNotMatch(source, /setError\(res\.failures\.join/);
});

test('all TeamView error paragraphs announce atomic assertive alert feedback', () => {
  const alerts = source.match(/className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/g) ?? [];
  assert.equal(alerts.length, 4);
});

test('Team errors redact credentials, preserve ordinary messages, and retain localized fallback', () => {
  const fixtures = [
    'Team service failed: api_key=INLINE_TEAM_KEY',
    'Member update failed: Bearer INLINE_TEAM_TOKEN',
    'Workspace error at https://user:INLINE_TEAM_PASSWORD@example.test',
    'Import failed: authorization: Basic INLINE_TEAM_BASIC_SECRET',
    'Service account failed: session_id=INLINE_TEAM_SESSION',
    'Import row failed ghp_0123456789abcdefghijkl',
  ];
  for (const fixture of fixtures) {
    assert.equal(safeTeamErrorMessage(new Error(fixture), 'Team operation failed.'), REDACTED_DISPLAY_VALUE, fixture);
  }
  assert.equal(safeTeamErrorMessage(new Error('Member could not be found.'), 'Team operation failed.'), 'Member could not be found.');
  assert.equal(safeTeamErrorMessage('Ordinary import row error.', 'Import failed.'), 'Ordinary import row error.');
  assert.equal(safeTeamErrorMessage({ message: 'secret=INLINE_UNKNOWN' }, 'Try again.'), 'Try again.');
  assert.equal(safeTeamErrorMessage(null, 'Try again.'), 'Try again.');
  assert.equal(safeTeamErrorMessage(new Error(''), 'Try again.'), 'Try again.');
});

test('Team error sanitization is non-mutating and never changes host payloads', () => {
  const original = { api_key: 'INLINE_TEAM_SOURCE_KEY', name: 'Local team' };
  const display = redactDisplayValue(original);
  assert.deepEqual(display, { api_key: REDACTED_DISPLAY_VALUE, name: 'Local team' });
  assert.equal(original.api_key, 'INLINE_TEAM_SOURCE_KEY');
  assert.ok(source.includes('window.openBot.addTeamMember('));
  assert.ok(source.includes('window.openBot.removeTeamMember('));
  assert.ok(source.includes('window.openBot.shareBot('));
  assert.ok(source.includes('window.openBot.unshareBot('));
  assert.ok(source.includes('window.openBot.importTeam('));
});
