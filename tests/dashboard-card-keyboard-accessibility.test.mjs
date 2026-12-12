/**
 * Dashboard metric-card interaction contract.
 *
 * Informational cards stay static; metric cards with actions must be
 * native buttons so they participate in Tab order and activate with
 * Enter/Space without custom keyboard handlers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DashboardView.tsx', import.meta.url),
  'utf8',
);

test('Dashboard metric actions render as native buttons; informational cards remain non-interactive', () => {
  const start = source.indexOf('{cards.map((card) => {');
  assert.notEqual(start, -1, 'Dashboard must render its metric cards from the cards collection');
  const end = source.indexOf('\n            })}', start);
  assert.notEqual(end, -1, 'metric-card rendering block must be complete');
  const block = source.slice(start, end);

  assert.match(block, /if \(card\.onClick\)/, 'only cards with an action receive interactive semantics');
  assert.match(block, /<button[\s\S]*?type="button"/, 'interactive metrics use a native button');
  assert.match(block, /onClick=\{card\.onClick\}/, 'the existing action remains attached to the button');
  assert.match(block, /appearance: 'none'/, 'native button presentation is normalized to the existing card surface');
  assert.match(block, /<div key=\{card\.label\} data-testid="dashboard-card" style=\{cardStyle\}>/, 'non-action metrics remain non-interactive content');
  assert.doesNotMatch(block, /<div\b[^>]*\bonClick=\{card\.onClick\}/, 'no clickable metric is left on a non-semantic div');
  assert.match(block, /\{card\.label\}/, 'metric labels remain visible');
  assert.match(block, /\{card\.value\}/, 'metric values remain visible');
  assert.match(block, /\{card\.hint\}/, 'optional metric hints remain visible');
  const contentStart = block.indexOf('const content = (');
  const contentEnd = block.indexOf('const cardStyle:', contentStart);
  const content = block.slice(contentStart, contentEnd);
  assert.ok(contentStart >= 0 && contentEnd > contentStart, 'shared metric content must remain present');
  assert.ok(!content.includes('<div') && !content.includes('</div>'), 'button content must not contain flow-content div elements');
  assert.equal(content.split('<span ').length - 1, 3, 'each metric line uses phrasing span content');
  assert.equal(content.split("display: 'block'").length - 1, 3, 'phrasing spans preserve the previous block layout');
});
