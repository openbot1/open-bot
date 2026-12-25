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
const THEME_STYLES = readFileSync(path.join(REPO, 'apps/desktop/src/renderer/styles.css'), 'utf8');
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

test('host probe and computer-list polls ignore late IPC responses after unmount', () => {
  assert.ok(SCREEN.includes('const listRequestGeneration = useRef(0);'));
  assert.ok(SCREEN.includes('const probeRequestGeneration = useRef(0);'));
  assert.ok(SCREEN.includes('if (!mountedRef.current || probeInFlight.current) return;'));
  assert.ok(SCREEN.includes('if (!mountedRef.current || listInFlight.current) return;'));
  assert.ok(SCREEN.includes('mountedRef.current && probeRequestGeneration.current === requestId'));
  assert.ok(SCREEN.includes('mountedRef.current && listRequestGeneration.current === requestId'));
  assert.ok(SCREEN.includes('if (!isCurrent()) return;'));
  assert.ok(SCREEN.includes('listRequestGeneration.current += 1;'));
  assert.ok(SCREEN.includes('probeRequestGeneration.current += 1;'));
  assert.ok(SCREEN.includes('listInFlight.current = false;'));
  assert.ok(SCREEN.includes('probeInFlight.current = false;'));
});

test('Computers mutations keep backend work but suppress late UI writes after unmount', () => {
  const handlers = [
    'async function handlePlan()',
    'async function handleCreate()',
    'async function handleComputerAction(',
    'async function handleSetVmNetwork(',
    'async function handleSetVmImage(',
    'async function handleShed()',
    'async function handleSetPriority(',
    'async function handleSetAutoShed(',
    'async function handleCheckGuest(',
  ];
  for (const signature of handlers) {
    const start = SCREEN.indexOf(signature);
    const end = SCREEN.indexOf('\n  }', start);
    assert.ok(start >= 0 && end > start, 'handler exists: ' + signature);
    const body = SCREEN.slice(start, end);
    const awaitIndex = body.indexOf('await callOpenBot');
    const successGuardIndex = body.indexOf('if (!mountedRef.current) return;', awaitIndex);
    assert.ok(awaitIndex >= 0 && successGuardIndex > awaitIndex, signature + ' ignores late successful responses');
    const catchIndex = body.indexOf('catch (err) {');
    const errorGuardIndex = body.indexOf('if (mountedRef.current) setActionError(', catchIndex);
    assert.ok(catchIndex >= 0 && errorGuardIndex > catchIndex, signature + ' suppresses late error UI writes');
    const finallyIndex = body.indexOf('finally {');
    if (signature === 'async function handlePlan()') {
      const loadingGuardIndex = body.indexOf('if (mountedRef.current) setPlanLoading(false);', finallyIndex);
      assert.ok(finallyIndex >= 0 && loadingGuardIndex > finallyIndex,
        signature + ' suppresses late loading-state cleanup after unmount');
    } else {
      const busyGuardIndex = body.indexOf('releaseBusyAction();', finallyIndex);
      assert.ok(finallyIndex >= 0 && busyGuardIndex > finallyIndex,
        signature + ' releases only its own in-flight action key');
    }
  }
});

test('Computers action busy state is keyed per operation so concurrent bot actions stay locked independently', () => {
  assert.ok(SCREEN.includes('const busyActionKeysRef = useRef<Set<string>>(new Set());'));
  assert.ok(SCREEN.includes('const [busyActions, setBusyActions] = useState<Set<string>>(() => new Set());'));
  assert.ok(SCREEN.includes('if (busyActionKeysRef.current.has(key)) return null;'));
  assert.ok(SCREEN.includes('busyActionKeysRef.current.add(key);'));
  assert.ok(SCREEN.includes('busyActionKeysRef.current.delete(key)'));
  assert.ok(SCREEN.includes('const isBusyAction = (key: string) => busyActions.has(key);'));
  assert.ok(SCREEN.includes("const releaseBusyAction = beginBusyAction(`${action}:${botId}`);"));
  assert.ok(SCREEN.includes("isBusyAction(`priority:${entry.botId}`)"));
  assert.ok(SCREEN.includes("isBusyAction(`guest:${computer.botId}`)"));
  assert.doesNotMatch(SCREEN, /busyAction ===|setBusyAction\(/);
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

test('resource columns use theme tokens, responsive layouts and forced-colors overrides', () => {
  assert.match(STYLES, /grid-template-columns:\s*repeat\(4/);
  assert.match(STYLES, /@media\s*\(max-width:\s*480px\)/);
  assert.match(STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(STYLES, /background:\s*transparent/);
  assert.match(STYLES, /border-right:\s*1px solid var\(--border\)/);
  assert.match(STYLES, /color:\s*var\(--text-dim\)/);
  assert.match(STYLES, /background:\s*var\(--accent\)/);
  assert.doesNotMatch(STYLES, /#[0-9a-fA-F]{3,8}\b/);
});

test('Light, Dark and Paper stale freshness text and warning rail meet contrast thresholds', () => {
  const warningRule = [...STYLES.matchAll(/\.computer-host-summary__warnings li\s*\{([^}]+)\}/g)].at(-1);
  assert.ok(warningRule, 'warning text has a scoped style rule');
  assert.match(warningRule[1], /color:\s*var\(--text\)/);

  const staleRule = [...STYLES.matchAll(/\.computer-host-summary__freshness--stale\s*\{([^}]+)\}/g)].at(-1);
  assert.ok(staleRule, 'stale freshness state has a scoped style rule');
  assert.match(staleRule[1], /color:\s*var\(--text\)/, 'small stale copy must use the primary ink token');
  assert.match(staleRule[1], /border-left:\s*2px solid var\(--warn\)/, 'warning remains identifiable without low-contrast text');
  assert.doesNotMatch(staleRule[1], /color:\s*var\(--warn\)/);

  const readBlock = (selector, all = false) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\test('Paper and Light warning text keeps AA ink contrast with a distinct warning rail', () => {
  const warningRule = [...STYLES.matchAll(/\.computer-host-summary__warnings li\s*\{([^}]+)\}/g)].at(-1);
  assert.ok(warningRule, 'warning text has a scoped style rule');
  assert.match(warningRule[1], /color:\s*var\(--text\)/);

  const staleRule = [...STYLES.matchAll(/\.computer-host-summary__freshness--stale\s*\{([^}]+)\}/g)].at(-1);
  assert.ok(staleRule, 'stale freshness state has a scoped style rule');
  assert.match(staleRule[1], /color:\s*var\(--text\)/, 'small stale copy must use the primary ink token');
  assert.match(staleRule[1], /border-left:\s*2px solid var\(--warn\)/, 'warning remains identifiable without low-contrast text');
  assert.doesNotMatch(staleRule[1], /color:\s*var\(--warn\)/);
});');
    const blocks = [...THEME_STYLES.matchAll(new RegExp(escaped + '\\s*\\{([^}]*)\\}', 'g'))];
    assert.ok(blocks.length > 0, 'theme tokens exist for ' + selector);
    return (all ? blocks : [blocks[0]]).reduce((tokens, match) => {
      for (const declaration of match[1].matchAll(/(--[a-z-]+)\\s*:\\s*([^;]+);/g)) {
        tokens[declaration[1]] = declaration[2].trim();
      }
      return tokens;
    }, {});
  };
  const baseTokens = readBlock(':root');
  const themes = [
    ['Light', ':root[data-theme="light"]', false],
    ['Dark', ':root[data-theme="dark"]', false],
    ['Paper', ':root[data-theme="paper"]', true],
  ];
  const channel = (hex) => {
    const value = hex.trim().replace(/^#/, '');
    assert.match(value, /^[0-9a-fA-F]{6}$/, 'expected an opaque six-digit theme color: ' + hex);
    const srgb = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
    return srgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  };
  const luminance = (hex) => {
    const [red, green, blue] = channel(hex);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (foreground, background) => {
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  for (const [name, selector, all] of themes) {
    const tokens = { ...baseTokens, ...readBlock(selector, all) };
    const textContrast = contrast(tokens['--text'], tokens['--bg-chat']);
    const railContrast = contrast(tokens['--warn'], tokens['--bg-chat']);
    assert.ok(textContrast >= 4.5, name + ' stale text must meet WCAG AA (got ' + textContrast.toFixed(2) + ':1)');
    assert.ok(railContrast >= 3, name + ' warning rail must be distinguishable (got ' + railContrast.toFixed(2) + ':1)');
  }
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


test('Computers host diagnostics and backend inventory do not revive the rejected dashboard-card treatment', () => {
  const columnRule = STYLES.match(/\.computer-host-summary__column\s*\{([^}]+)\}/);
  assert.ok(columnRule, 'flat host metric column rule exists');
  assert.match(columnRule[1], /background:\s*transparent/);
  assert.match(columnRule[1], /border-right:\s*1px solid var\(--border\)/);
  assert.doesNotMatch(columnRule[1], /border-radius|box-shadow/);

  const backendRule = VIEW_STYLES.match(/\.computers-view__backend-row\s*\{([^}]+)\}/);
  assert.ok(backendRule, 'backend inventory row rule exists');
  assert.match(backendRule[1], /display:\s*grid/);
  assert.match(backendRule[1], /border-bottom:\s*1px solid var\(--border\)/);
  assert.match(backendRule[1], /background:\s*transparent/);
  assert.doesNotMatch(backendRule[1], /border-radius|box-shadow/);

  const sectionRule = VIEW_STYLES.match(/\.computers-view__section\s*\{([^}]+)\}/);
  assert.ok(sectionRule, 'workspace section separator rule exists');
  assert.match(sectionRule[1], /border-radius:\s*0/);
  assert.match(sectionRule[1], /background:\s*transparent/);
});

test('plan create action is visually separated from the horizontal table scrollbar', () => {
  assert.match(SCREEN, /className="btn computers-view__plan-create" data-testid="computers-plan-create"/);
  assert.match(VIEW_STYLES, /\.computers-view__plan-create\s*\{[^}]*display:\s*block[^}]*margin-top:\s*12px/s);
});

test('Computers plan, queue and allocation tables use focusable horizontal scroll regions', () => {
  const wrappers = [...SCREEN.matchAll(/className="computers-view__table-wrap"/g)];
  assert.equal(wrappers.length, 3, 'plan, queue and allocations each have a keyboard-focusable scroll region');
  assert.equal([...SCREEN.matchAll(/onKeyDown=\{handleTableRegionKeyDown\}/g)].length, 3,
    'all three table regions implement real keyboard horizontal scrolling');
  assert.equal([...SCREEN.matchAll(/aria-describedby="computers-(?:plan|queue|allocations)-table-help"/g)].length, 3,
    'every scroll region announces its keyboard instructions');
  assert.match(SCREEN, /function handleTableRegionKeyDown/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(SCREEN.includes("event.key === '" + key + "'"), 'keyboard table navigation supports ' + key);
  }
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
  assert.match(SCREEN, /<main className="computers-view" data-testid="computers-workspace" aria-labelledby="computers-workspace-heading">/);
  assert.match(SCREEN, /<h1 id="computers-workspace-heading">\{t\('computers\.title'\)\}<\/h1>/);
  assert.match(SCREEN, /<header className="computers-view__hero">/);
  assert.equal([...SCREEN.matchAll(/<h1(?:\s|>)/g)].length, 1, 'the named primary workspace has one localized h1');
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
  assert.match(SCREEN, /computers-view__backend-list/);
  assert.match(SCREEN, /data-available=\{b\.available \? 'true' : 'false'\}/);
  assert.match(SCREEN, /computers-view__auto-shed/);
  assert.match(SCREEN, /data-testid="computers-plan-table-wrap"/);
  assert.match(SCREEN, /data-testid="computers-queue-table-wrap"/);
  assert.match(SCREEN, /data-testid="computers-allocations-table-wrap"/);
  assert.match(SCREEN, /callOpenBot<ComputersProbeView>\('computers:probe', 'probeComputers'\)/);
  assert.match(SCREEN, /callOpenBot<ComputerStatusView\[]>\('computers:list', 'listComputers'\)/);
  assert.match(SCREEN, /callOpenBot<ComputerQueueView>\('computers:set-auto-shed', 'setComputerAutoShed'/);
});

test('table scrolling instructions are localized in every shipped language', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      path.join(REPO, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'),
      'utf8',
    ));
    assert.equal(typeof messages['computers.tableScrollHelp'], 'string', locale + ' table keyboard help');
    assert.ok(messages['computers.tableScrollHelp'].trim().length > 0, locale + ' non-empty table keyboard help');
  }
  assert.match(SCREEN, /t\('computers\.tableScrollHelp'\)/);
});

test('Computers workspace layout adapts at desktop, tablet and phone widths', () => {
  assert.match(VIEW_STYLES, /\.computers-view \{[\s\S]*?max-width:\s*1600px/);
  assert.match(VIEW_STYLES, /\.computers-view__hero/);
  assert.match(VIEW_STYLES, /\.computers-view__section/);
  assert.match(VIEW_STYLES, /\.computers-view__backend-list/);
  assert.match(VIEW_STYLES, /@media\s*\(max-width:\s*920px\)/);
  assert.match(VIEW_STYLES, /@media\s*\(max-width:\s*720px\)/);
  assert.match(VIEW_STYLES, /grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(VIEW_STYLES, /\.computers-view__table-wrap:focus-visible/);
  assert.match(VIEW_STYLES, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(VIEW_STYLES, /@media\s*\(forced-colors:\s*active\)/);
  assert.doesNotMatch(VIEW_STYLES, /#[0-9a-fA-F]{3,8}\b/);
});

test('scheduler queue reads are latest-request-wins and invalidated by mutations and unmount', () => {
  assert.ok(SCREEN.includes('const queueLoadGeneration = useRef(0);'));
  assert.ok(SCREEN.includes('const mountedRef = useRef(false);'));
  assert.ok(SCREEN.includes('const requestId = ++queueLoadGeneration.current;'));
  assert.ok(SCREEN.includes('mountedRef.current && queueLoadGeneration.current === requestId'));
  assert.ok(SCREEN.includes('if (data && isCurrent()) setQueue('));
  assert.ok(SCREEN.includes('if (isCurrent()) setActionError('));
  assert.ok(SCREEN.includes('mountedRef.current = true;'));
  assert.ok(SCREEN.includes('mountedRef.current = false;'));
  assert.ok(SCREEN.includes('queueLoadGeneration.current += 1;'));
  const priority = SCREEN.slice(SCREEN.indexOf('async function handleSetPriority'), SCREEN.indexOf('async function handleSetAutoShed'));
  assert.ok(priority.indexOf('queueLoadGeneration.current += 1;') < priority.indexOf('setQueue(data)'), 'priority snapshot invalidates older queue polls');
  const autoShed = SCREEN.slice(SCREEN.indexOf('async function handleSetAutoShed'), SCREEN.indexOf('async function handleCheckGuest'));
  assert.ok(autoShed.indexOf('queueLoadGeneration.current += 1;') < autoShed.indexOf('setQueue(data)'), 'auto-shed snapshot invalidates older queue polls');
  const shed = SCREEN.slice(SCREEN.indexOf('async function handleShed'), SCREEN.indexOf('async function handleSetPriority'));
  assert.ok(shed.includes('await loadQueue();'), 'shed refreshes the scheduler queue after its action');
});

