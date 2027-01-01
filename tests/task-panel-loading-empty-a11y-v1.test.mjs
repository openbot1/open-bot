import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/TaskPanel.tsx'),
  'utf8',
);
const STYLES = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/TaskPanel.css'),
  'utf8',
);
const VISUAL_SMOKE = readFileSync(
  path.join(ROOT, 'tests/task-panel-loading-empty-visual-smoke.test.mjs'),
  'utf8',
);

test('Task Panel keeps one persistent polite live region for loading and settled empty results', () => {
  const panelStart = COMPONENT.indexOf('return (');
  const liveStart = COMPONENT.indexOf('<span\n          className="task-panel__live-status"');
  const liveEnd = COMPONENT.indexOf('</span>', liveStart);
  const emptyConditionStart = COMPONENT.indexOf('{!loading && !error && tasks.length === 0 && (');
  assert.ok(panelStart >= 0 && liveStart > panelStart && liveEnd > liveStart, 'live region is mounted in the panel header');
  assert.ok(emptyConditionStart > liveEnd, 'the live region is outside the conditional visible empty-state branch');
  const liveRegion = COMPONENT.slice(liveStart, liveEnd);
  assert.match(liveRegion, /role="status"/);
  assert.match(liveRegion, /aria-live="polite"/);
  assert.match(liveRegion, /aria-atomic="true"/);
  assert.match(
    liveRegion,
    /\{loading \? t\('task\.loading'\) : error \? t\('app\.loadBotsError'\) : tasks\.length === 0 \? \[t\('task\.emptyLine1'\), t\('task\.emptyLine2'\)\]\.join\(' '\) : ''\}/,
    'loading and settled-empty copy update the same mounted node',
  );
  assert.equal((COMPONENT.match(/role="status"/g) ?? []).length, 1, 'the empty paragraph does not create a second conditional live region');
});

test('Task Panel exposes its visible empty state only after loading settles', () => {
  const emptyState = COMPONENT.match(
    /\{!loading && !error && tasks\.length === 0 && \(\s*<p className="empty">[\s\S]*?<\/p>\s*\)\}/,
  )?.[0];
  assert.ok(emptyState, 'empty-state copy is guarded by the settled condition');
  assert.match(emptyState, /t\('task\.emptyLine1'\)/);
  assert.match(emptyState, /t\('task\.emptyLine2'\)/);
  assert.doesNotMatch(emptyState, /role=|aria-live=/, 'the permanent live region owns announcements');
});

test('Task Panel keeps a stable refresh name and marks task results busy while loading', () => {
  assert.match(
    COMPONENT,
    /<button className="btn secondary task-panel__refresh" onClick=\{onRefresh\} disabled=\{loading\}>\s*\{t\('task\.refresh'\)\}/,
    'refresh retains its name while loading and stays disabled until ready',
  );
  assert.match(COMPONENT, /<ul className="task-list" aria-busy=\{loading\}>/);
});

test('Task Panel live status is visually hidden without being removed from the accessibility tree', () => {
  assert.match(STYLES, /\.task-panel__live-status\s*\{[\s\S]*?position:\s*absolute/);
  assert.match(STYLES, /width:\s*1px/);
  assert.match(STYLES, /height:\s*1px/);
  assert.match(STYLES, /overflow:\s*hidden/);
  assert.match(STYLES, /clip-path:\s*inset\(50%\)/);
  assert.doesNotMatch(STYLES, /display:\s*none|visibility:\s*hidden/);
  assert.match(STYLES, /\.task-panel__refresh\s*\{[\s\S]*?min-width:\s*max-content[\s\S]*?white-space:\s*nowrap/);
});

test('real-Electron evidence smoke runs only when its dedicated workflow flag is set', () => {
  assert.match(VISUAL_SMOKE, /const evidenceMode = process\.env\.TASK_PANEL_EVIDENCE === '1'/);
  assert.match(VISUAL_SMOKE, /const hasDisplay = evidenceMode && Boolean\(process\.env\.DISPLAY\)/);
  assert.match(VISUAL_SMOKE, /const headSha = process\.env\.TASK_PANEL_EVIDENCE_HEAD_SHA/);
  assert.match(VISUAL_SMOKE, /evidence must be bound to exact PR head/);
});
