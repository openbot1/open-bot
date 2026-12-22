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

test('interactive dashboard metrics use native, labelled buttons', () => {
  assert.match(COMPONENT, /<button[\s\S]*?className="dashboard-metric dashboard-metric-action"/);
  assert.match(COMPONENT, /aria-label=\{/);
  assert.match(COMPONENT, /card\.label/);
  assert.match(COMPONENT, /card\.value/);
  assert.match(COMPONENT, /onClick=\{card\.onClick\}/);
  assert.match(COMPONENT, /<article[^>]*className="dashboard-metric"/);
  assert.doesNotMatch(COMPONENT, /<div[^>]*data-testid="dashboard-card"[^>]*onClick=/);
});

test('dashboard exposes a named main landmark and announces loading state', () => {
  assert.match(COMPONENT, /<main[^>]*aria-labelledby="dashboard-heading"/);
  assert.match(COMPONENT, /<h2 id="dashboard-heading">/);
  assert.match(COMPONENT, /role="status" aria-live="polite"/);
});

test('per-bot metrics remain a semantic table in a keyboard-scrollable region', () => {
  assert.match(COMPONENT, /role="region"\s+aria-label=\{t\('dashboard\.perBotToday'\)\}\s+tabIndex=\{0\}/);
  assert.match(COMPONENT, /<table className="dashboard-table">/);
  assert.match(COMPONENT, /<th scope="col"/);
  assert.match(COMPONENT, /className="dashboard-bot-link"/);
});

test('dashboard presentation does not rely on per-element inline styles', () => {
  assert.equal((COMPONENT.match(/\bstyle=\{/g) ?? []).length, 1, 'only the data-driven tool-call bar may use an inline width');
  assert.ok(COMPONENT.includes('className="dashboard-tool-fill" style={{ width: `${share}%` }}'));
  assert.match(COMPONENT, /import '\.\/DashboardView\.css';/);
});

test('KPI cards use responsive auto-fit layout and usable narrow-screen columns', () => {
  assert.match(STYLES, /grid-template-columns:\s*repeat\(auto-fit, minmax\(min\(100%, 174px\), 1fr\)\)/);
  assert.match(STYLES, /@media \(max-width: 680px\)/);
  assert.match(STYLES, /@media \(max-width: 390px\)/);
});

test('keyboard focus, reduced motion and forced-colors modes are explicitly styled', () => {
  assert.match(STYLES, /\.dashboard-metric-action:focus-visible/);
  assert.match(STYLES, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(STYLES, /@media \(forced-colors: active\)/);
  assert.match(STYLES, /outline-color: Highlight/);
});

test('dashboard cards and sections use application theme tokens', () => {
  assert.match(STYLES, /border:\s*1px solid var\(--border\)/);
  assert.match(STYLES, /background:\s*var\(--bg-panel\)/);
  assert.match(STYLES, /color:\s*var\(--text\)/);
  assert.match(STYLES, /color:\s*var\(--text-dim\)/);
});

test('loading status uses primary ink on the chat surface in the Paper theme', () => {
  const loadingRule = STYLES.match(/\.dashboard-loading\s*\{([^}]+)\}/);
  assert.ok(loadingRule, 'loading state has a scoped style rule');
  assert.match(loadingRule[1], /color:\s*var\(--text\)/);
});
