import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/TaskPanel.tsx'),
  'utf8',
);

test('task refresh progress is announced politely through a persistent atomic status region', () => {
  assert.match(
    VIEW,
    /<span\s+className="hint"\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"\s+data-testid="task-panel-loading"\s*>\s*\{loading \? t\('task\.loading'\) : ''\}\s*<\/span>/,
    'the live region remains mounted and only announces the loading transition',
  );
});

test('task results are marked busy during refresh and refresh remains disabled while loading', () => {
  assert.match(VIEW, /<ul className="task-list" aria-busy=\{loading\}>/);
  assert.match(VIEW, /<button className="btn secondary" onClick=\{onRefresh\} disabled=\{loading\}>/);
  assert.match(VIEW, /\{t\('task\.refresh'\)\}/);
});
