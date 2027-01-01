import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/DashboardView.tsx'),
  'utf8',
);
const STYLES = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/DashboardView.css'),
  'utf8',
);

test('interactive Dashboard resource actions use native, labelled buttons', () => {
  assert.match(COMPONENT, /<button[\s\S]*?className="dashboard-resource dashboard-resource--action"/);
  assert.match(COMPONENT, /aria-label=\{[\s\S]*?resource\.label[\s\S]*?resource\.value/);
  assert.match(COMPONENT, /onClick=\{resource\.onClick\}/);
  assert.match(COMPONENT, /data-resource=\{resource\.id\}/);
  assert.match(COMPONENT, /<div key=\{resource\.id\} className="dashboard-resource"/);
  assert.doesNotMatch(COMPONENT, /data-testid="dashboard-card"/);
});

test('Dashboard exposes a named main landmark and announces loading state', () => {
  assert.match(COMPONENT, /<main[^>]*aria-labelledby="dashboard-heading"/);
  assert.match(COMPONENT, /<h2 id="dashboard-heading">/);
  assert.match(COMPONENT, /className="dashboard-view__live-status" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(COMPONENT, /data-testid="dashboard-refresh"/);
  assert.match(COMPONENT, /refreshSequenceRef\.current/);
  assert.match(COMPONENT, /t\('dashboard.updated'\)/);
});

test('Dashboard refresh handles rejected local IPC calls and clears the loading state', () => {
  const refreshStart = COMPONENT.indexOf('const refresh = useCallback(async () =>');
  const refreshEnd = COMPONENT.indexOf('}, [bots, t]);', refreshStart);
  const refreshBody = COMPONENT.slice(refreshStart, refreshEnd);
  const helperStart = COMPONENT.indexOf('async function callOpenBot');
  const helperEnd = COMPONENT.indexOf('\n}', helperStart);
  const helperBody = COMPONENT.slice(helperStart, helperEnd);
  assert.ok(refreshStart >= 0 && refreshEnd > refreshStart, 'refresh callback is present');
  assert.match(refreshBody, /catch\s*\{[\s\S]*?setRefreshMessage\(message\)/);
  assert.match(refreshBody, /setRefreshError\(message\)/);
  assert.match(refreshBody, /finally\s*\{[\s\S]*?setLoading\(false\)[\s\S]*?setRefreshing\(false\)/);
  assert.doesNotMatch(helperBody, /catch/, 'IPC rejection must reach refresh-level error handling');
  assert.match(COMPONENT, /data-testid="dashboard-refresh-error"/);
});

test('operational metrics and resource counters are distinct, named regions', () => {
  assert.match(COMPONENT, /data-testid="dashboard-primary-metrics"/);
  assert.match(COMPONENT, /data-testid="dashboard-resource-rail"/);
  assert.match(COMPONENT, /data-testid="dashboard-metric"/);
  assert.match(COMPONENT, /data-testid="dashboard-resource"/);
  for (const metric of ['bots', 'runs', 'tokens', 'tools', 'errors']) {
    assert.ok(COMPONENT.includes("id: '" + metric + "'"), 'metric exists: ' + metric);
  }
  for (const resource of ['memory', 'router', 'connected', 'automations']) {
    assert.ok(COMPONENT.includes("id: '" + resource + "'"), 'resource exists: ' + resource);
  }
  assert.doesNotMatch(COMPONENT, /dashboard-card/);
});

test('per-agent workload remains a semantic table in a keyboard-scrollable region', () => {
  assert.match(COMPONENT, /role="region" tabIndex=\{0\} aria-label=\{t\('dashboard\.perBotToday'\)\}/);
  assert.match(COMPONENT, /<table className="dashboard-table">/);
  assert.match(COMPONENT, /<th scope="col"/);
  assert.match(COMPONENT, /className="dashboard-bot-link"/);
  assert.match(COMPONENT, /onClick=\{\(\) => onOpenBot\(row\.botId\)\}/);
});

test('top-tool distribution and empty state report only recorded local events', () => {
  assert.match(COMPONENT, /stats\.topToolsToday\.map/);
  assert.match(COMPONENT, /className="dashboard-tool-track"/);
  assert.match(COMPONENT, /data-testid="dashboard-tool-empty"/);
  assert.match(COMPONENT, /t\('dashboard\.noToolCallsToday'\)/);
  assert.match(COMPONENT, /onOpenEventLog/);
  assert.doesNotMatch(COMPONENT, /WebSocket|EventSource|fetch\(/);
});

test('Dashboard date follows the active application locale', () => {
  assert.match(COMPONENT, /import \{ useLocale, useT \} from '\.\.\/i18n\/useT';/);
  assert.match(COMPONENT, /const locale = useLocale\(\)/);
  assert.match(COMPONENT, /new Intl\.DateTimeFormat\(locale, \{ dateStyle: 'full' \}\)/);
  assert.doesNotMatch(COMPONENT, /DateTimeFormat\(undefined/);
});

test('Dashboard uses existing local sources and no per-element inline styles', () => {
  for (const method of ['getUsage', 'getHarnessThreadLog', 'getMemoryStatus', 'getComposioState', 'listAutomations']) {
    assert.ok(COMPONENT.includes("'" + method + "'"), 'existing local source ' + method + ' remains');
  }
  assert.match(COMPONENT, /aggregateDashboard\(/);
  assert.doesNotMatch(COMPONENT, /\bstyle=\{/);
  assert.match(COMPONENT, /import '\.\/DashboardView\.css';/);
});

test('metric rails use responsive desktop and phone layouts', () => {
  assert.match(STYLES, /\.dashboard-primary-metrics\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(STYLES, /\.dashboard-resource-rail\s*\{[\s\S]*?grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(STYLES, /@media \(max-width: 680px\)/);
  assert.match(STYLES, /\.dashboard-primary-metrics\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(STYLES, /\.dashboard-resource-rail\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(STYLES, /overflow-x:\s*auto/);
});

test('keyboard focus, reduced motion and forced-colors modes are explicitly styled', () => {
  assert.match(STYLES, /\.dashboard-resource--action:focus-visible/);
  assert.match(STYLES, /\.dashboard-bot-link:focus-visible/);
  assert.match(STYLES, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(STYLES, /@media \(forced-colors: active\)/);
  assert.match(STYLES, /outline-color: Highlight/);
});

test('Dashboard uses application theme tokens and Paper-readable loading text', () => {
  assert.match(STYLES, /border-(?:top|right|bottom):\s*1px solid var\(--border\)/);
  assert.match(STYLES, /background:\s*var\(--bg-panel\)/);
  assert.match(STYLES, /color:\s*var\(--text\)/);
  assert.match(STYLES, /color:\s*var\(--text-dim\)/);
  const loadingRule = STYLES.match(/\.dashboard-view__loading\s*\{([^}]+)\}/);
  assert.ok(loadingRule, 'loading state has a scoped style rule');
  assert.match(loadingRule[1], /color:\s*var\(--text\)/);
});


test('Dashboard metric regions have accurate localized accessible names in all shipped locales', () => {
  assert.match(COMPONENT, /data-testid="dashboard-primary-metrics"[^>]*aria-label=\{t\('dashboard\.primaryMetrics'\)\}/);
  assert.match(COMPONENT, /data-testid="dashboard-resource-rail"[^>]*aria-label=\{t\('dashboard\.resources'\)\}/);
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const messages = JSON.parse(readFileSync(
      path.join(ROOT, 'apps/desktop/src/renderer/i18n/locales', locale + '.json'),
      'utf8',
    ));
    assert.equal(typeof messages['dashboard.primaryMetrics'], 'string', locale + ' primary metrics label');
    assert.equal(typeof messages['dashboard.resources'], 'string', locale + ' resources label');
    assert.equal(typeof messages['dashboard.refreshError'], 'string', locale + ' refresh error message');
    assert.ok(messages['dashboard.primaryMetrics'].trim().length > 0, locale + ' primary metrics label is non-empty');
    assert.ok(messages['dashboard.resources'].trim().length > 0, locale + ' resources label is non-empty');
    assert.ok(messages['dashboard.refreshError'].trim().length > 0, locale + ' refresh error message is non-empty');
  }
});
