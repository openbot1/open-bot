import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/FleetConsoleView.tsx', import.meta.url),
  'utf8',
);

test('Fleet Console serializes role mutations through the shared busy guard', () => {
  const start = source.indexOf('async function handleSetRole');
  const end = source.indexOf('\n  async function handleRemoveUser', start);
  assert.ok(start >= 0 && end > start, 'expected the role-update handler');
  const handler = source.slice(start, end);
  assert.match(handler, /setBusy\(true\)/);
  assert.match(handler, /await callOpenBot<FleetConsoleUserView>\('fleet:console-set-role'/);
  assert.match(handler, /finally \{\s*setBusy\(false\);\s*\}/);
});

test('Fleet Console role selectors are disabled while a role mutation is in flight', () => {
  assert.match(
    source,
    /<select\s+value=\{user\.role\}\s+disabled=\{busy\}\s+onChange=\{\(e\) => void handleSetRole/,
  );
});
