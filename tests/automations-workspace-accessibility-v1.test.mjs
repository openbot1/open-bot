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


test('inactive Automations tabs keep their aria-controls target mounted and hidden', () => {
  for (const [tab, panelId, testId] of [
    ['list', 'automations-panel-list', 'automations-inactive-panel-list'],
    ['history', 'automations-panel-history', 'automations-inactive-panel-history'],
  ]) {
    const start = source.indexOf(`{tab !== '${tab}' && (`);
    const marker = `data-testid="${testId}"`;
    const markerIndex = source.indexOf(marker, start);
    const end = source.indexOf('/>', markerIndex);
    assert.ok(start >= 0 && markerIndex > start && end > markerIndex, tab + ' inactive panel placeholder is mounted');
    const placeholder = source.slice(start, end + 2);
    assert.ok(placeholder.includes(`id="${panelId}"`), tab + ' aria-controls target keeps its ID');
    assert.ok(placeholder.includes('hidden'), tab + ' inactive panel is hidden');
  }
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

test('selected-bot combobox has a visible programmatic label', () => {
  assert.match(source, /<label htmlFor="automation-bot">\{t\('automations\.botSelectLabel'\)\}<\/label>/);
  assert.match(source, /<select\s+id="automation-bot"/);
});

test('Automation workspace navigation stays responsive and visibly focused', () => {
  assert.match(css, /overflow-x:\s*auto/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /var\(--bg-panel\)/);
  assert.match(css, /var\(--automation-tab-muted\)/);
});

function automationCssRule(selector) {
  const selectorText = selector.replace(' {', '').trim();
  const start = css.lastIndexOf(selectorText);
  assert.notEqual(start, -1, `missing theme rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.ok(open >= 0 && close > open, `invalid CSS rule: ${selector}`);
  return css.slice(open + 1, close);
}

function automationCssMediaRule(preference) {
  const marker = `@media (prefers-color-scheme: ${preference})`;
  const mediaStart = css.indexOf(marker);
  assert.notEqual(mediaStart, -1, `missing ${preference}-scheme media query`);
  const mediaOpen = css.indexOf('{', mediaStart);
  const ruleOpen = css.indexOf('{', mediaOpen + 1);
  const ruleClose = css.indexOf('}', ruleOpen + 1);
  assert.ok(ruleOpen > mediaOpen && ruleClose > ruleOpen, `invalid ${preference}-scheme token rule`);
  return css.slice(ruleOpen + 1, ruleClose);
}

function automationLinearLuminance(hex) {
  const values = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255);
  const linear = values.map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

test('System-light tab color is not inherited from the system-dark override', () => {
  assert.match(
    css,
    /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\) \.automation-workspace\s*\{/,
    'the no-manual-theme override only applies while the OS preference is dark',
  );
});

test('unselected Automation tabs meet WCAG AA contrast in all app themes', () => {
  const palettes = [
    { name: 'system light', rule: automationCssMediaRule('light'), background: '#FAF9F6' },
    { name: 'manual light', rule: automationCssRule(':root[data-theme="light"] .automation-workspace {'), background: '#FAF9F6' },
    { name: 'manual dark', rule: automationCssRule(':root[data-theme="dark"] .automation-workspace {'), background: '#131315' },
    { name: 'system dark', rule: automationCssMediaRule('dark'), background: '#131315' },
    { name: 'paper', rule: automationCssRule(':root[data-theme="paper"] .automation-workspace {'), background: '#f7f2e7' },
  ];
  for (const palette of palettes) {
    const match = palette.rule.match(/--automation-tab-muted:\s*(#[0-9a-fA-F]{6})\s*;/);
    assert.ok(match, `${palette.name} tab foreground is defined`);
    const foreground = automationLinearLuminance(match[1]);
    const background = automationLinearLuminance(palette.background);
    const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    assert.ok(contrast >= 4.5, `${palette.name} unselected tab contrast is ${contrast.toFixed(2)}:1`);
  }
});

test('fast Automation runs keep live feedback visible for one perceptible interval', () => {
  assert.match(source, /const RUNNING_FEEDBACK_MIN_MS = 320/);
  assert.match(source, /const startedAt = Date\.now\(\)/);
  assert.match(source, /RUNNING_FEEDBACK_MIN_MS - \(Date\.now\(\) - startedAt\)/);
  assert.match(source, /if \(remaining > 0\) await new Promise\(\(resolve\) => setTimeout\(resolve, remaining\)\)/);
});

test('Automation run-now control exposes and enforces its in-flight state', () => {
  assert.match(source, /const isRunning = Boolean\([\s\S]*running\[a\.id\][\s\S]*run\.status === 'running'/);
  assert.match(source, /data-testid="automation-run-now"[\s\S]*aria-busy=\{isRunning\}/);
  assert.match(source, /disabled=\{!a\.enabled \|\| isRunning\}/);
  assert.match(source, /isRunning \? t\('automations\.runStatus\.running'\) : t\('automations\.runNow'\)/);
});

test('run history suppresses active records while live runtime state remains announced', () => {
  const historyStart = source.indexOf('const historyRows: HistoryRow[]');
  const historyEnd = source.indexOf('const visibleHistoryRows', historyStart);
  const history = source.slice(historyStart, historyEnd);
  assert.match(history, /run is AutomationRunLike & \{ status: 'ok' \| 'error' \| 'skipped' \}/);
  assert.match(history, /run\.status !== 'running'/);
  assert.doesNotMatch(history, /status:\s*'running'/);
  assert.doesNotMatch(source, /<option value="running">/);
  assert.match(source, /data-testid="automation-runtime-stat-running"[\s\S]*aria-live="polite"/);
  assert.match(source, /allRuns\.filter\(\(run\) => run\.status === 'running'\)/);
  assert.match(source, /aria-busy=\{isRunning\}/);
});

test('active executions render as named live rows apart from settled run history', () => {
  const start = source.indexOf('const liveRunRows =');
  const end = source.indexOf('const selectedBot =', start);
  assert.ok(start >= 0 && end > start, 'live execution model is derived before rendering');
  const liveRows = source.slice(start, end);
  assert.match(liveRows, /allRuns[\s\S]*?run\.status === 'running'/);
  assert.match(liveRows, /Object\.entries\(running\)/);
  assert.match(liveRows, /persistedAutomationIds\.has\(automationId\)/);
  assert.match(source, /data-testid="automation-live-runs"[\s\S]*?role="region"[\s\S]*?aria-labelledby="automation-live-runs-title"/);
  assert.ok(source.includes('{liveRunRows.length > 0 && ('), 'live rows render regardless of the selected tab');
  assert.ok(!source.includes("tab === 'list' && liveRunRows.length"), 'live rows are not gated to the List tab');
  assert.match(source, /data-testid="automation-live-run-list"[\s\S]*?aria-live="polite"[\s\S]*?aria-relevant="additions removals"/);
  assert.match(source, /data-testid="automation-live-run-row"/);
  assert.match(source, /automationName\(run\.automationId\)/);
  assert.match(css, /\.automation-live-runs/);
  assert.match(css, /\.automation-live-run-row/);
  assert.match(css, /@media \(max-width: 640px\)/);
});

test('per-automation recent runs suppress active executions and history count is settled-only', () => {
  assert.match(source, /const settledRuns = \(runs\[a\.id\] \?\? \[\]\)\.filter\(\(run\) => run\.status !== 'running'\)/);
  assert.match(source, /\{settledRuns\.length > 0 && \([\s\S]*?settledRuns\.map\(/);
  assert.doesNotMatch(source, /\{runs\[a\.id\]\.map\(/);
  assert.match(source, /data-testid="automation-runtime-stat-history"[\s\S]*?historyRows\.length/);
});

test('Automation run and retry reserve synchronously before invoking IPC', () => {
  assert.match(source, /runningAutomationIdsRef = useRef\(new Set<string>\(\)\)/);
  assert.match(source, /const reserveAutomationRun = \(automationId: string\): boolean =>/);
  assert.match(source, /runningAutomationIdsRef\.current\.has\(automationId\)/);
  assert.match(source, /runningAutomationIdsRef\.current\.add\(automationId\)/);
  assert.match(source, /allRuns\.some\(\(run\) => run\.automationId === automationId && run\.status === 'running'\)/);
  assert.match(source, /if \(!a\.enabled \|\| !reserveAutomationRun\(a\.id\)\) return;/);
  assert.match(source, /if \(!target \|\| !reserveAutomationRun\(target\.automationId\)\) return;/);
  assert.match(source, /runningAutomationIdsRef\.current\.delete\(automationId\)/);
});

test('destructive automation confirmation returns focus to the persistent List tab', () => {
  assert.match(source, /data-testid="automations-tab-list"/);
  const confirmStart = source.lastIndexOf('{pendingConfirm && (');
  const confirmEnd = source.indexOf('/>', confirmStart);
  assert.ok(confirmStart >= 0 && confirmEnd > confirmStart, 'the pending confirmation is rendered');
  const confirmation = source.slice(confirmStart, confirmEnd);
  assert.ok(confirmation.includes('fallbackTestId="automations-tab-list"'), 'the view-local fallback is passed into ConfirmModal');
  assert.ok(confirmation.includes('focusFallbackOnConfirm'), 'destructive confirmation selects the fallback before the async delete');
});

test('Automation workspace is a labelled main landmark', () => {
  assert.match(source, /<main className="panel automation-workspace" aria-labelledby="automation-workspace-heading">/);
  assert.match(source, /<h2 id="automation-workspace-heading" className="automation-workspace-title">/);
});
test('polite Automations load announcements stay visually hidden but accessible', () => {
  assert.match(source, /className="automation-status-announcer"[\s\S]*?role="status"[\s\S]*?aria-live="polite"/);
  assert.match(css, /\.automation-status-announcer\s*\{[^}]*position:\s*absolute;[^}]*width:\s*1px;[^}]*height:\s*1px;[^}]*overflow:\s*hidden;[^}]*clip:\s*rect\(0, 0, 0, 0\);/s);
  assert.match(source, /\{loading && <p aria-hidden="true">/);
});
