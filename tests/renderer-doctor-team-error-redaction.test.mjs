import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/teamErrorRedaction.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', target: 'node24', write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const { REDACTED_DISPLAY_VALUE, safeTeamErrorMessage } = await import(helperUrl);
const source = readFileSync(new URL('../apps/desktop/src/renderer/components/DoctorTeamPanel.tsx', import.meta.url), 'utf8');

test('all DoctorTeamPanel exception and import-failure sinks use the canonical display redactor', () => {
  assert.ok(source.includes("import { safeTeamErrorMessage } from './teamErrorRedaction';"));
  assert.equal((source.match(/safeTeamErrorMessage\(/g) ?? []).length, 5);
  assert.doesNotMatch(source, /e instanceof Error\s*\?\s*e\.message/);
  assert.ok(source.includes("safeTeamErrorMessage(res.failures.join('\\n')"));
  assert.ok(source.includes('window.openBot.importTeamApply({ bundle, overwrite })'));
  assert.ok(source.includes('window.openBot.updateBot({'));
});

test('DoctorTeamPanel error surfaces stay assertive and atomic', () => {
  const alerts = source.match(/className="error" role="alert" aria-live="assertive" aria-atomic="true"/g) ?? [];
  assert.equal(alerts.length, 4);
  for (const id of ['doctor-team-doctor-error', 'doctor-team-error', 'doctor-team-rail-error', 'doctor-team-engine-error']) {
    assert.ok(source.includes(`data-testid="${id}"`), `missing error region ${id}`);
  }
});

test('exception text redaction masks credentials and preserves ordinary messages / localized fallback', () => {
  const secrets = [
    'Doctor failed: api_key=INLINE_DOCTOR_KEY',
    'Team import failed: Bearer INLINE_TEAM_IMPORT_TOKEN',
    'Engine update failed: authorization: Basic INLINE_ENGINE_BASIC',
    'Service account failed: https://team-user:INLINE_TEAM_PASSWORD@example.test',
    'Import row failed ghp_0123456789abcdefghijkl',
  ];
  for (const value of secrets) assert.equal(safeTeamErrorMessage(new Error(value), 'Team operation failed.'), REDACTED_DISPLAY_VALUE);
  assert.equal(safeTeamErrorMessage(new Error('Team member not found.'), 'Team operation failed.'), 'Team member not found.');
  assert.equal(safeTeamErrorMessage({ message: 'api_key=INLINE_UNKNOWN' }, 'Try again.'), 'Try again.');
  assert.equal(safeTeamErrorMessage(null, 'Try again.'), 'Try again.');
});
