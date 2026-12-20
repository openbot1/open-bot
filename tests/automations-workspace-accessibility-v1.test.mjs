import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.tsx', import.meta.url),
  'utf8',
);
const css = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AutomationsView.css', import.meta.url),
  'utf8',
);

test('Automations workspace exposes keyboard-operable tabs and labelled panels', () => {
  assert.match(source, /role="tablist"/);
  assert.match(source, /aria-orientation="horizontal"/);
  assert.match(source, /role="tab"/);
  assert.match(source, /id="automations-tab-list"\s+role="tab"\s+aria-controls="automations-panel-list"/);
  assert.match(source, /id="automations-tab-history"\s+role="tab"\s+aria-controls="automations-panel-history"/);
  assert.match(source, /aria-selected=\{tab === 'list'\}/);
  assert.match(source, /aria-selected=\{tab === 'history'\}/);
  assert.match(source, /role="tabpanel"/);
  assert.match(source, /id="automations-panel-list"/);
  assert.match(source, /id="automations-panel-history"/);
  assert.match(source, /aria-labelledby="automations-tab-list"/);
  assert.match(source, /aria-labelledby="automations-tab-history"/);
  assert.match(source, /case 'ArrowRight'/);
  assert.match(source, /case 'ArrowLeft'/);
  assert.match(source, /case 'Home'/);
  assert.match(source, /case 'End'/);
  assert.match(source, /document\.getElementById[\s\S]*nextTab[\s\S]*\.focus\(\)/);
});

test('Automation run-history rows use a native button inside list items', () => {
  const rowStart = source.indexOf('<li key={row.id}>');
  const rowEnd = source.indexOf('</li>', rowStart);
  assert.ok(rowStart >= 0 && rowEnd > rowStart, 'run-history row list item exists');
  const rowMarkup = source.slice(rowStart, rowEnd);
  const itemOpenEnd = rowMarkup.indexOf('>');
  const itemOpenTag = rowMarkup.slice(0, itemOpenEnd + 1);
  assert.doesNotMatch(itemOpenTag, /onClick=/, 'the list item itself is not an interactive control');
  assert.match(rowMarkup, /<button\s+type="button"\s+className="automation-run-history-row"/);
  assert.match(rowMarkup, /data-testid="run-history-row"/);
  assert.match(rowMarkup, /onClick=\{\(\) => setSelectedRunId\(row\.id\)\}/);
});

test('Automation workspace navigation stays responsive and visibly focused', () => {
  assert.match(css, /overflow-x:\s*auto/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /var\(--bg-panel\)/);
  assert.match(css, /var\(--text-dim\)/);
});
