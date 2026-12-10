import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/HookCommandSection.tsx'),
  'utf8',
);

test('Hooks command, form, test-run, test-gate, and log failures are assertive alerts', () => {
  const alerts = [
    ['hooks-command-error', /<p className="error" role="alert" data-testid="hooks-command-error">\{hookCommandsError\}<\/p>/],
    ['hooks-command-form-error', /\{formError && <p className="error" role="alert" data-testid="hooks-command-form-error">\{formError\}<\/p>\}/],
    ['hooks-command-test-error', /<p className="error" role="alert" data-testid="hooks-command-test-error">\{testRun\.result\.error \?\? t\('settings\.hooksCommandSaveError'\)\}<\/p>/],
    ['hooks-testgate-error', /\{testGateError && <p className="error" role="alert" data-testid="hooks-testgate-error">\{testGateError\}<\/p>\}/],
    ['hooks-log-error', /<p className="error" role="alert" data-testid="hooks-log-error">\{hookLogError\}<\/p>/],
  ];
  for (const [name, pattern] of alerts) {
    assert.match(VIEW, pattern, name + ' is announced assertively');
  }
});

test('successful test-gate save is announced as a polite atomic status', () => {
  assert.match(
    VIEW,
    /\{testGateSaved && <p className="success" role="status" aria-live="polite" aria-atomic="true" data-testid="hooks-testgate-saved">\{t\('settings\.hooksTestGateSaved'\)\}<\/p>\}/,
    'saved result is announced politely and atomically',
  );
});
