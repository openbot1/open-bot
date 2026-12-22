import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ComputerHostSummary.tsx'),
  'utf8',
);
const STYLES = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ComputerHostSummary.css'),
  'utf8',
);
const VIEW_STYLES = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ComputersView.css'),
  'utf8',
);
const SCREEN = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ComputersView.tsx'),
  'utf8',
);
const HELPER = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/computerResourcePresentation.ts'),
  'utf8',
);

const compiled = ts.transpileModule(HELPER, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
const { ratioToPercent, usedPercentFromFreeRatio } = await import(helperUrl);

test('host resource ratios become bounded integer percentages', () => {
  assert.equal(ratioToPercent(0), 0);
  assert.equal(ratioToPercent(0.256), 26);
  assert.equal(ratioToPercent(1), 100);
  assert.equal(ratioToPercent(-0.5), 0);
  assert.equal(ratioToPercent(1.5), 100);
  assert.equal(ratioToPercent(Number.NaN), null);
  assert.equal(ratioToPercent(Number.POSITIVE_INFINITY), null);
});

test('free-space ratios require valid capacity and become bounded used-space percentages', () => {
  assert.equal(usedPercentFromFreeRatio(1, 100), 0);
  assert.equal(usedPercentFromFreeRatio(0.75, 100), 25);
  assert.equal(usedPercentFromFreeRatio(0, 100), 100);
  assert.equal(usedPercentFromFreeRatio(-1, 100), 100);
  assert.equal(usedPercentFromFreeRatio(2, 100), 0);
  assert.equal(usedPercentFromFreeRatio(Number.NaN, 100), null);
  assert.equal(usedPercentFromFreeRatio(0, 0), null, 'zero capacity must not appear as 100% used');
  assert.equal(usedPercentFromFreeRatio(0, Number.NaN), null);
});

test('Computers host probe delegates to a read-only summary component', () => {
  assert.match(SCREEN, /import ComputerHostSummary from '\.\/ComputerHostSummary';/);
  assert.match(SCREEN, /<ComputerHostSummary profile=\{profile\} stale=\{probeStale\} \/>/);
  assert.match(SCREEN, /callOpenBot<ComputersProbeView>\('computers:probe', 'probeComputers'\)/);
  assert.match(SCREEN, /callOpenBot<ComputerStatusView\[]>\('computers:list', 'listComputers'\)/);
  assert.doesNotMatch(COMPONENT, /window\.openBot|setBotTool|computers:/);
});

test('host probe freshness records successful snapshots and marks failed refreshes stale', () => {
  assert.match(COMPONENT, /Date\.parse\(profile\.probedAt\)/);
  assert.match(COMPONENT, /new Date\(probeTimestamp\)\.toLocaleString\(\)/);
  assert.match(COMPONENT, /computers\.hostProbeTimeUnavailable/);
  assert.doesNotMatch(SCREEN, /probeUpdatedAt|setProbeUpdatedAt/);
  assert.match(SCREEN, /setProbeStale\(false\)/);
  assert.match(SCREEN, /setProbeStale\(true\)/);
  assert.match(COMPONENT, /data-testid="computer-host-freshness"/);
  assert.match(COMPONENT, /data-stale=\{stale \? 'true' : 'false'\}/);
  assert.match(COMPONENT, /t\('computers\.hostProbeLastUpdated', \{ time: lastUpdatedLabel \}\)/);
  assert.match(COMPONENT, /t\('computers\.hostProbeStale', \{ time: lastUpdatedLabel \}\)/);
});

test('RAM and disk meters expose bounded accessible progress semantics', () => {
  assert.match(COMPONENT, /role="progressbar"/);
  assert.match(COMPONENT, /aria-label=\{label\}/);
  assert.match(COMPONENT, /aria-valuemin=\{0\}/);
  assert.match(COMPONENT, /aria-valuemax=\{100\}/);
  assert.match(COMPONENT, /aria-valuenow=\{value\}/);
  assert.match(COMPONENT, /aria-valuetext=\{valueText\}/);
  assert.match(COMPONENT, /testId="computer-host-memory-used"/);
  assert.match(COMPONENT, /testId="computer-host-disk-used"/);
  assert.match(COMPONENT, /usedPercentFromFreeRatio\(profile\.memory\.freeRatio, profile\.memory\.totalBytes\)/);
  assert.match(COMPONENT, /usedPercentFromFreeRatio\(disk\.freeRatio, disk\.totalBytes\)/);
});

test('normalized one-minute load average is not misrepresented as CPU utilization percent', () => {
  assert.match(COMPONENT, /loadPerCore is the one-minute load average divided by logical cores/);
  assert.match(COMPONENT, /Math.max\(0, profile\.cpu\.loadPerCore\)\.toFixed\(2\)/);
  assert.match(COMPONENT, /t\('computers\.loadPerCore', \{ ratio: cpuLoadPerCore \}\)/);
  assert.doesNotMatch(COMPONENT, /cpuLoadPerCore[^\n]*%/);
});

test('logical core count and one-minute load-per-core labels are translated in all supported locales', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'),
      'utf8',
    ));
    assert.equal(typeof messages['computers.logicalCores'], 'string', locale + ' logical-core label');
    assert.ok(messages['computers.logicalCores'].includes('{count}'), locale + ' logical-core count placeholder');
    assert.equal(typeof messages['computers.loadPerCore'], 'string', locale + ' load-per-core label');
    assert.ok(messages['computers.loadPerCore'].includes('{ratio}'), locale + ' load-per-core ratio placeholder');
    assert.equal(typeof messages['computers.hostProbeLastUpdated'], 'string', locale + ' host snapshot freshness');
    assert.ok(messages['computers.hostProbeLastUpdated'].includes('{time}'), locale + ' freshness time placeholder');
    assert.equal(typeof messages['computers.hostProbeStale'], 'string', locale + ' stale host snapshot');
    assert.ok(messages['computers.hostProbeStale'].includes('{time}'), locale + ' stale time placeholder');
    assert.equal(typeof messages['computers.hostProbeTimeUnavailable'], 'string', locale + ' invalid probe timestamp fallback');
    assert.ok(messages['computers.liveNote'].includes('5') && messages['computers.liveNote'].includes('30'), locale + ' distinct list/queue and host refresh intervals');
  }
  assert.match(COMPONENT, /t\('computers\.logicalCores', \{ count: profile\.cpu\.logicalCores \}\)/);
  assert.match(COMPONENT, /t\('computers\.loadPerCore', \{ ratio: cpuLoadPerCore \}\)/);
  assert.doesNotMatch(COMPONENT, /\\$\{profile\.cpu\.logicalCores\} core/);
});

test('host metadata, virtualization, GPUs and warnings remain visible', () => {
  for (const marker of [
    'profile.hostname',
    'profile.osVersion',
    'profile.cpu.model',
    'profile.cpu.physicalCores',
    'profile.cpu.speedMhz',
    'profile.virtualization.detail',
    'profile.gpus.map',
    'profile.warnings.map',
  ]) {
    assert.ok(COMPONENT.includes(marker), `missing host detail: ${marker}`);
  }
});

test('resource cards use theme tokens, responsive columns and forced-colors overrides', () => {
  assert.match(STYLES, /grid-template-columns:\s*repeat\(auto-fit/);
  assert.match(STYLES, /@media\s*\(max-width:\s*480px\)/);
  assert.match(STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(STYLES, /background:\s*var\(--bg-panel\)/);
  assert.match(STYLES, /border:\s*1px solid var\(--border\)/);
  assert.match(STYLES, /color:\s*var\(--text-dim\)/);
  assert.match(STYLES, /background:\s*var\(--accent\)/);
  assert.doesNotMatch(STYLES, /#[0-9a-fA-F]{3,8}\b/);
});

test('Paper warning copy uses primary ink on its chat-surface background', () => {
  const warningRule = [...STYLES.matchAll(/\.computer-host-summary__warnings li\s*\{([^}]+)\}/g)].at(-1);
  assert.ok(warningRule, 'warning text has a scoped style rule');
  assert.match(warningRule[1], /color:\s*var\(--text\)/);
});


test('Computers actions consistently use the shared button component styles', () => {
  const buttons = [...SCREEN.matchAll(/<button\b[\s\S]*?>/g)].map(([markup]) => markup);
  assert.equal(buttons.length, 13, 'the current Computers view exposes thirteen explicit button actions');
  for (const button of buttons) {
    const className = button.match(/\bclassName="([^"]+)"/)?.[1] ?? '';
    assert.ok(className.split(/\s+/).includes('btn'), 'action uses shared btn styling: ' + button);
    assert.ok(className.split(/\s+/).every((name) => /^[a-z0-9_-]+$/.test(name)), 'button classes are stable tokens: ' + button);
  }
});


test('progressbar value text is localized instead of hard-coded English', () => {
  assert.match(COMPONENT, /valueText=\{t\('computers\.resourceUsedPercent', \{ percent: memoryUsed \}\)\}/);
  assert.match(COMPONENT, /valueText=\{t\('computers\.resourceUsedPercent', \{ percent: used \}\)\}/);
  assert.doesNotMatch(COMPONENT, /\$\{(?:memoryUsed|used)\}% used/);
});


test('Computers plan, queue and allocation tables use focusable horizontal scroll regions', () => {
  const wrappers = [...SCREEN.matchAll(/<div className="computers-view__table-wrap" role="region" tabIndex=\{0\}/g)];
  assert.equal(wrappers.length, 3, 'plan, queue and allocations each have a keyboard-focusable scroll region');
  for (const marker of [
    'data-testid="computers-plan-table-wrap"',
    'data-testid="computers-queue-table-wrap"',
    'data-testid="computers-allocations-table-wrap"',
  ]) assert.ok(SCREEN.includes(marker), 'missing table region marker: ' + marker);
  assert.match(VIEW_STYLES, /overflow-x:\s*auto/);
  assert.match(VIEW_STYLES, /overscroll-behavior-x:\s*contain/);
  assert.match(VIEW_STYLES, /:focus-visible\s*\{/);
  assert.match(VIEW_STYLES, /@media\s*\(forced-colors:\s*active\)/);
});


test('Computers route presents a structured production workspace without changing IPC ownership', () => {
  assert.match(SCREEN, /<main className="computers-view" data-testid="computers-workspace">/);
  assert.match(SCREEN, /<header className="computers-view__hero">/);
  assert.match(SCREEN, /<h1>\{t\('computers\.title'\)\}<\/h1>/);
  assert.match(SCREEN, /computers-view__live-note/);
  assert.match(SCREEN, /computers-view__alerts/);
  assert.match(SCREEN, /role="status" aria-live="polite"/);
  assert.match(SCREEN, /role="alert"/);
  for (const [id, key] of [
    ['computers-probe-heading', 'computers.probeTitle'],
    ['computers-backends-heading', 'computers.backendsTitle'],
    ['computers-plan-heading', 'computers.planTitle'],
    ['computers-queue-heading', 'computers.queueTitle'],
    ['computers-allocations-heading', 'computers.allocationsTitle'],
  ]) {
    assert.ok(SCREEN.includes('id="' + id + '"'), 'missing section heading id: ' + id);
    assert.ok(SCREEN.includes('aria-labelledby="' + id + '"'), 'missing section landmark label: ' + id);
    assert.ok(SCREEN.includes("t('" + key + "')"), 'section title remains localized: ' + key);
  }
  assert.match(SCREEN, /computers-view__backend-grid/);
  assert.match(SCREEN, /data-available=\{b\.available \? 'true' : 'false'\}/);
  assert.match(SCREEN, /computers-view__auto-shed/);
  assert.match(SCREEN, /data-testid="computers-plan-table-wrap"/);
  assert.match(SCREEN, /data-testid="computers-queue-table-wrap"/);
  assert.match(SCREEN, /data-testid="computers-allocations-table-wrap"/);
  assert.match(SCREEN, /callOpenBot<ComputersProbeView>\('computers:probe', 'probeComputers'\)/);
  assert.match(SCREEN, /callOpenBot<ComputerStatusView\[]>\('computers:list', 'listComputers'\)/);
  assert.match(SCREEN, /callOpenBot<ComputerQueueView>\('computers:set-auto-shed', 'setComputerAutoShed'/);
});

test('Computers workspace layout adapts at desktop, tablet and phone widths', () => {
  assert.match(VIEW_STYLES, /\.computers-view \{[\s\S]*?max-width:\s*1680px/);
  assert.match(VIEW_STYLES, /\.computers-view__hero/);
  assert.match(VIEW_STYLES, /\.computers-view__section/);
  assert.match(VIEW_STYLES, /\.computers-view__backend-grid/);
  assert.match(VIEW_STYLES, /@media\s*\(max-width:\s*920px\)/);
  assert.match(VIEW_STYLES, /@media\s*\(max-width:\s*720px\)/);
  assert.match(VIEW_STYLES, /grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(VIEW_STYLES, /\.computers-view__table-wrap:focus-visible/);
  assert.match(VIEW_STYLES, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(VIEW_STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.doesNotMatch(VIEW_STYLES, /#[0-9a-fA-F]{3,8}\b/);
});
