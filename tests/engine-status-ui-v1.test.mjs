import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const component = readFileSync(
  join(repo, 'apps/desktop/src/renderer/components/EngineStatusView.tsx'),
  'utf8',
);
const settingsBotModelTab = readFileSync(
  join(repo, 'apps/desktop/src/renderer/components/SettingsBotModelTab.tsx'),
  'utf8',
);
const styles = readFileSync(
  join(repo, 'apps/desktop/src/renderer/styles.css'),
  'utf8',
);
const settingsView = readFileSync(
  join(repo, 'apps/desktop/src/renderer/components/SettingsView.tsx'),
  'utf8',
);
const settingsFixture = readFileSync(
  join(repo, 'tests/fixtures/settings-loading-v068c-harness.tsx'),
  'utf8',
);

function findCompiled(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findCompiled(full, name);
      if (found) return found;
    } else if (entry.name === name) {
      return full;
    }
  }
  throw new Error(`compiled ${name} not found under ${dir}`);
}

function loadEngineDomIdHelper() {
  const outDir = mkdtempSync(join(tmpdir(), 'engine-status-dom-id-'));
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'),
    '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
    '--outDir', outDir,
    join(repo, 'apps/desktop/src/renderer/components/engineStatusDomId.ts'),
  ], { stdio: 'pipe' });
  return createRequire(import.meta.url)(findCompiled(outDir, 'engineStatusDomId.js'));
}

const { engineStatusDomId } = loadEngineDomIdHelper();

function loadEngineRedetectStateHelper() {
  const outDir = mkdtempSync(join(tmpdir(), 'engine-redetect-state-'));
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'),
    '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
    '--outDir', outDir,
    join(repo, 'apps/desktop/src/renderer/components/engineRedetectState.ts'),
  ], { stdio: 'pipe' });
  return createRequire(import.meta.url)(findCompiled(outDir, 'engineRedetectState.js'));
}

const { reserveEngineRedetect, releaseEngineRedetect } = loadEngineRedetectStateHelper();

function loadEngineStatusAnnouncementHelper() {
  const outDir = mkdtempSync(join(tmpdir(), 'engine-status-announcement-'));
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'),
    '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
    '--outDir', outDir,
    join(repo, 'apps/desktop/src/renderer/components/engineStatusAnnouncement.ts'),
  ], { stdio: 'pipe' });
  return createRequire(import.meta.url)(findCompiled(outDir, 'engineStatusAnnouncement.js'));
}

const { changedEngineStatusEntries } = loadEngineStatusAnnouncementHelper();
function loadEngineInventoryFilterHelper() {
  const outDir = mkdtempSync(join(tmpdir(), 'engine-inventory-filter-'));
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'),
    '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
    '--outDir', outDir,
    join(repo, 'apps/desktop/src/renderer/components/engineInventoryFilter.ts'),
  ], { stdio: 'pipe' });
  return createRequire(import.meta.url)(findCompiled(outDir, 'engineInventoryFilter.js'));
}

const { filterEngineInventory } = loadEngineInventoryFilterHelper();


test('overlapping per-engine redetects keep independent spinners and same-engine requests single-flight', () => {
  const pending = new Set();
  assert.equal(reserveEngineRedetect(pending, 'engineA'), true);
  assert.equal(reserveEngineRedetect(pending, 'engineB'), true);
  assert.equal(reserveEngineRedetect(pending, 'engineA'), false);
  assert.deepEqual([...pending].sort(), ['engineA', 'engineB']);

  releaseEngineRedetect(pending, 'engineA');
  assert.equal(pending.has('engineA'), false);
  assert.equal(pending.has('engineB'), true, 'finishing A must not clear B while B is still pending');

  releaseEngineRedetect(pending, 'engineB');
  assert.equal(pending.size, 0);
});

test('Settings routes per-engine redetect state through an immutable snapshot', () => {
  assert.match(settingsView, /redetectingEngineKindsRef = useRef\(new Set<string>\(\)\)/);
  assert.match(settingsView, /reserveEngineRedetect\(redetectingEngineKindsRef\.current, kind\)/);
  assert.match(settingsView, /releaseEngineRedetect\(redetectingEngineKindsRef\.current, kind\)/);
  assert.match(settingsView, /setRedetectingEngineKinds\(new Set\(redetectingEngineKindsRef\.current\)\)/);
  assert.match(component, /redetectingKinds\.has\(engine\.kind\)/);
  assert.match(settingsFixture, /redetectingEngineKinds:\s*new Set<string>\(\)/);
});

test('engine availability remains a navigable status without per-card live announcements', () => {
  assert.match(component, /role="status"\s+aria-live="off"/);
});

test('engine status announcement batches only changed or newly discovered rows', () => {
  const previous = new Map([
    ['engine-a', 'unavailable'],
    ['engine-b', 'available'],
  ]);
  const current = [
    { kind: 'engine-a', label: 'Claude Code', status: 'available' },
    { kind: 'engine-b', label: 'Codex', status: 'available' },
    { kind: 'engine-c', label: 'Custom ACP', status: 'unknown' },
  ];
  assert.deepEqual(
    changedEngineStatusEntries(previous, current),
    [current[0], current[2]],
  );
});

test('engine cards use one atomic polite announcement while per-card badges remain quiet', () => {
  assert.match(
    component,
    /className="engine-status-announcement"\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"/,
  );
  assert.match(component, /role="status"\s+aria-live="off"/);
  assert.match(styles, /\.engine-status-announcement\s*\{[^}]*clip:\s*rect\(0, 0, 0, 0\)/s);
});

test('engine detection errors are exposed through an assertive alert region', () => {
  assert.match(settingsBotModelTab, /<p className="error" role="alert">/);
});

test('engine cards do not expose internal kind identifiers as display text', () => {
  assert.equal(component.includes('<p className="engine-status-card__kind">{engine.kind}</p>'), false);
});

test('engine inventory renders labelled status cards and keeps every existing action wired', () => {
  assert.match(component, /className="engine-status-list"/);
  assert.match(component, /data-testid="engine-status-list"/);
  assert.match(component, /className="engine-status-card"/);
  assert.match(component, /engineStatusDomId\(engine\.kind\)/);
  assert.doesNotMatch(component, /engine\.kind\.replace\(/);
  assert.match(component, /role="status"/);
  assert.match(component, /aria-labelledby=\{titleId \+ ' ' \+ toggleLabelId\}/);
  assert.match(component, /htmlFor=\{toggleId\}/);
  assert.match(component, /onToggle\(engine\.kind, e\.target\.checked\)/);
  assert.match(component, /aria-label=\{\x60\$\{t\('settings\.enginesRedetectOne'\)\}: \$\{engine\.label\}\x60\}/);
  assert.match(component, /aria-label=\{\x60\$\{t\('settings\.customCliEdit'\)\}: \$\{engine\.label\}\x60\}/);
  assert.match(component, /aria-label=\{\x60\$\{t\('settings\.customCliRemove'\)\}: \$\{engine\.label\}\x60\}/);
  assert.match(component, /onRedetectOne\(engine\.kind\)/);
  assert.match(component, /onEditCustom\(engine\)/);
  assert.match(component, /onRemoveCustom\(engine\)/);
  assert.match(component, /engine\.status === 'available'/);
  assert.match(component, /engine\.status === 'unknown'/);
  assert.match(component, /engineReasonText\(engine\)/);
});

test('engine inventory styles are responsive, focus-visible and forced-colors safe', () => {
  assert.match(styles, /\.engine-status-list\s*\{[^}]*display:\s*grid/s);
  assert.match(styles, /grid-template-columns:\s*repeat\(auto-fit/);
  assert.match(styles, /@media\s*\(max-width:\s*480px\)/);
  assert.match(styles, /\.engine-status-card :is\(button, input\):focus-visible/);
  assert.match(styles, /@media\s*\(forced-colors:\s*active\)/);
});


test('engine DOM id encoding is stable, DOM-safe and collision-free for custom and Unicode kinds', () => {
  const kinds = [
    'claude-code',
    'claude:code',
    'claude/code',
    'custom-acp:team/agent',
    'custom-acp:team:agent',
    'a_b',
    'a-b',
    'é',
    'e\u0301',
    '😀',
    '',
  ];
  const ids = kinds.map(engineStatusDomId);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => /^engine-[a-z0-9-]+$/.test(id)));
  assert.equal(engineStatusDomId('claude-code'), engineStatusDomId('claude-code'));
  assert.notEqual(engineStatusDomId('a:b'), engineStatusDomId('a/b'));
});


function cssBlock(selector) {
  const declaration = selector + ' {';
  const selectorStart = styles.indexOf(declaration);
  assert.ok(selectorStart >= 0, 'missing CSS theme selector ' + selector);
  const open = styles.indexOf('{', selectorStart);
  const close = styles.indexOf('}', open);
  assert.ok(open >= selectorStart && close > open, 'invalid CSS block for ' + selector);
  return styles.slice(open + 1, close);
}

function cssHex(block, name) {
  const prefix = '--' + name + ':';
  const start = block.indexOf(prefix);
  assert.ok(start >= 0, 'missing theme token ' + prefix);
  const end = block.indexOf(';', start);
  const value = block.slice(start + prefix.length, end).trim();
  assert.match(value, /^#[0-9a-fA-F]{6}$/);
  return value;
}

function relativeLuminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255);
  const linear = rgb.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const values = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('Engine inventory cards use a refined low-motion, theme-token visual treatment', () => {
  assert.match(styles, /\.engine-status-card\s*\{[^}]*padding:\s*16px/s);
  assert.match(styles, /background:\s*var\(--bg-panel\)/);
  assert.match(styles, /\.engine-status-card:hover\s*\{[^}]*box-shadow:/s);
  assert.match(styles, /\.engine-status-card:focus-within\s*\{[^}]*border-color:\s*var\(--accent\)/s);
  assert.match(styles, /\.engine-status-card__title\s*\{[^}]*font-size:\s*15px/s);
  assert.match(styles, /\.engine-status-card__toggle\s*\{[^}]*background:\s*var\(--bg-panel\)/s);
  assert.match(styles, /\.engine-status-card__actions \.btn:not\(:disabled\):hover/);
  assert.match(styles, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(styles, /@media\s*\(forced-colors:\s*active\)/);
});

test('Engine reason and muted metadata text meet WCAG AA 4.5:1 in light, system-dark, dark and paper themes', () => {
  const themes = [
    ['light', cssBlock(':root')],
    ['system-dark', cssBlock(':root:not([data-theme])')],
    ['dark', cssBlock(':root[data-theme="dark"]')],
    ['paper', cssBlock(':root[data-theme="paper"]')],
  ];
  const rule = (selector) => {
    const selectorStart = styles.indexOf(selector);
    assert.ok(selectorStart >= 0, 'missing Engine style selector ' + selector);
    const open = styles.indexOf('{', selectorStart);
    const close = styles.indexOf('}', open);
    return styles.slice(open + 1, close);
  };
  assert.match(
    component,
    /className="engine-status-card__reason" style=\{\{ color: 'var\(--warn-text\)' \}\}/,
    'Engine reason foreground must resolve from the active theme token on every packaged platform',
  );
  assert.ok(rule('.engine-status-card__details .engine-status-card__reason').includes('color: var(--warn-text);'));
  assert.ok(rule('.engine-status-card__kind').includes('color: var(--engine-muted-text);'));
  assert.ok(rule('.engine-status-card__details p').includes('color: var(--engine-muted-text);'));
  assert.ok(rule('.card[data-section="engines"] .hint').includes('color: var(--engine-muted-text);'));
  for (const [theme, block] of themes) {
    for (const token of ['warn-text', 'engine-muted-text']) {
      const foreground = cssHex(block, token);
      for (const backgroundToken of ['bg-chat', 'bg-panel']) {
        const background = cssHex(block, backgroundToken);
        const ratio = contrastRatio(foreground, background);
        assert.ok(ratio >= 4.5, theme + ' Engine ' + token + ' contrast on --' + backgroundToken + ' is ' + ratio.toFixed(2) + ':1; expected at least 4.5:1');
      }
    }
  }
});


test('engine inventory search indexes only visible metadata and normalizes accents', () => {
  const engines = [
    {
      kind: 'only-kind-secret',
      label: 'Résumé CLI',
      status: 'available',
      binary: 'claude',
      binaryPath: '/opt/homebrew/bin/claude',
      version: '1.8.2',
      account: { label: 'Alice@example.test' },
    },
    {
      kind: 'cursor',
      label: 'Cursor CLI',
      status: 'unavailable',
      binaryPath: 'C:\\Tools\\cursor.exe',
      version: '0.48.0',
      reasonDetail: 'Not installed',
      account: { label: 'Local profile' },
    },
  ];

  assert.deepEqual(filterEngineInventory(engines, 'resume', 'all'), [engines[0]]);
  assert.deepEqual(filterEngineInventory(engines, 'HOMEbrew', 'all'), [engines[0]]);
  assert.deepEqual(filterEngineInventory(engines, 'CLAUDE', 'all'), [engines[0]], 'search must include the visible command name');
  assert.deepEqual(filterEngineInventory(engines, 'ALICE@EXAMPLE', 'all'), [engines[0]]);
  assert.deepEqual(filterEngineInventory(engines, '0.48', 'all'), [engines[1]]);
  assert.deepEqual(filterEngineInventory(engines, 'only-kind-secret', 'all'), [], 'search must not expose internal engine kinds');
});

test('engine readiness filter groups unknown and unavailable sources as attention', () => {
  const engines = [
    { label: 'Codex', status: 'available' },
    { label: 'Claude', status: 'unknown' },
    { label: 'Cursor', status: 'unavailable' },
    { label: 'Custom ACP', status: 'unknown', binaryPath: null, version: null, account: null, reasonDetail: null },
  ];

  assert.deepEqual(
    filterEngineInventory(engines, '', 'available').map((engine) => engine.label),
    ['Codex'],
  );
  assert.deepEqual(
    filterEngineInventory(engines, '', 'attention').map((engine) => engine.label),
    ['Claude', 'Cursor', 'Custom ACP'],
  );
  assert.deepEqual(filterEngineInventory(engines, '   ', 'all'), engines);
});

test('engine inventory toolbar has labelled search, native status filter and explicit no-results state', () => {
  assert.match(component, /className="engine-status-toolbar" role="search"/);
  assert.match(component, /htmlFor="engine-status-search"/);
  assert.match(component, /type="search"/);
  assert.match(component, /htmlFor="engine-status-filter"/);
  assert.match(component, /data-testid="engine-status-filter"/);
  assert.match(component, /engine-status-filter-empty/);
  assert.match(component, /settings\.enginesVisibleCount/);
  assert.match(styles, /\.engine-status-toolbar\s*\{/);
  assert.match(styles, /@media \(max-width: 680px\)/);
  assert.match(styles, /@media \(max-width: 480px\)/);
});
