import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsConnectionsTab.tsx', import.meta.url),
  'utf8',
);

test('Settings Connections announces identity lookup failures as alerts', () => {
  const start = source.indexOf('{authError && (');
  const retry = source.indexOf('data-testid="connectors-retry"', start);
  assert.ok(start >= 0 && retry > start, 'identity error and retry control remain present');
  const errorBlock = source.slice(start, retry);
  assert.match(errorBlock, /<p className="error" role="alert" aria-atomic="true">\{authError\}<\/p>/);
});

test('Settings Connections announces OAuth connector outcomes as polite status updates', () => {
  assert.match(
    source,
    /\{connectorMessage && <p role="status" aria-live="polite" aria-atomic="true">\{connectorMessage\}<\/p>\}/,
  );
});
