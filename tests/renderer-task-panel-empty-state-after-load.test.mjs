import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/TaskPanel.tsx', import.meta.url),
  'utf8',
);

test('task empty state is withheld while a refresh is in progress', () => {
  assert.match(
    source,
    /\{!loading && tasks\.length === 0 && \([\s\S]*?data-testid="task-panel-empty"/,
  );
});

test('settled empty state is announced politely as one status update', () => {
  const empty = source.match(
    /<p(?=[^>]*data-testid="task-panel-empty")[^>]*>[\s\S]*?<\/p>/,
  )?.[0];

  assert.ok(empty, 'empty-state paragraph is present');
  assert.match(empty, /role="status"/);
  assert.match(empty, /aria-live="polite"/);
  assert.match(empty, /aria-atomic="true"/);
  assert.match(empty, /t\('task\.emptyLine1'\)/);
  assert.match(empty, /t\('task\.emptyLine2'\)/);
});
