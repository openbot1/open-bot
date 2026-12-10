import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'A2aClientView.tsx',
);

test('A2A Client errors are alerts and success notices are polite atomic statuses', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');
  assert.match(
    source,
    /<p className="error" role="alert" data-testid="a2a-client-error">\{error\}<\/p>/,
    'shared A2A errors are assertive alerts',
  );
  assert.match(
    source,
    /<p className="notice ok" role="status" aria-live="polite" aria-atomic="true" data-testid="a2a-client-notice">\{notice\}<\/p>/,
    'trusted-agent success feedback is a polite atomic status',
  );
  assert.match(
    source,
    /data-testid="a2a-retry" onClick=\{\(\) => void load\(\)\}/,
    'the existing load retry remains attached to the error path',
  );
  for (const message of [
    "t('a2a.trustedOk'",
    "t('a2a.removedOk'",
    "t('a2a.loadError'",
  ]) {
    assert.ok(source.includes(message), `existing localized feedback remains: ${message}`);
  }
});
