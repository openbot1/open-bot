import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];
const keys = [
  'workspace.searchClear',
  'workspace.searchEmpty',
  'workspace.searchLabel',
  'workspace.searchPlaceholder',
  'workspace.searchResults',
];

test('Workspace Manager search reuses the shared accent normalizer and requires every query token', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  const settingsTabs = read('apps/desktop/src/renderer/components/settings/settingsTabs.ts');
  assert.ok(panel.includes("import { normalizeSearchText } from './settings/settingsTabs';"));
  assert.ok(settingsTabs.includes('export function normalizeSearchText(text: string): string'));
  assert.ok(settingsTabs.includes(".normalize('NFD')"));
  assert.ok(settingsTabs.includes(".replace(/[\\u0300-\\u036f]/g, '')"));
  assert.ok(panel.includes('const searchTokens = normalizeSearchText(searchQuery)'));
  assert.ok(panel.includes('normalizeSearchText(['));
  assert.ok(panel.includes("split(/\\s+/)"));
  assert.ok(panel.includes('searchTokens.every((token) => searchable.includes(token))'));
  for (const field of ['workspace.name', 'workspace.id', 'workspace.status', 'workspace.profile']) {
    assert.ok(panel.includes(field), `search includes ${field}`);
  }
  assert.ok(panel.includes('workspace.botId ??'));
  assert.ok(panel.includes('workspace.isolation?.kind ??'));
  assert.ok(panel.includes('workspace.isolation?.detail ??'));
});

test('Workspace Manager search exposes labelled, clearable controls and live result state', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.ok(panel.includes('const searchInputId = useId()'));
  assert.ok(panel.includes('<label htmlFor={searchInputId}>{t(\'workspace.searchLabel\')}</label>'));
  assert.ok(panel.includes('type="search"'));
  assert.ok(panel.includes('aria-controls="workspace-grid"'));
  assert.ok(panel.includes('<section className="workspace-grid" id="workspace-grid"'));
  assert.ok(panel.includes('data-testid="workspace-search"'));
  assert.ok(panel.includes('data-testid="workspace-search-clear"'));
  assert.ok(panel.includes('aria-live="polite" aria-atomic="true"'));
  assert.ok(panel.includes('data-testid="workspace-search-empty"'));
  assert.ok(panel.includes('filteredWorkspaces.map((workspace) =>'));
  assert.ok(css.includes('.workspace-search-panel'));
  assert.ok(css.includes('flex-wrap: wrap'));
  assert.ok(css.includes('font-variant-numeric: tabular-nums'));
  assert.match(css, /\\.workspace-grid\\s*\\{[^}]*grid-template-columns:\\s*repeat\\(auto-fit,/s, 'unused grid tracks must collapse so a small inventory uses available width');
});

test('Workspace search keys are translated, non-empty and sorted in all supported locales', () => {
  for (const locale of locales) {
    const data = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    for (const key of keys) {
      assert.equal(typeof data[key], 'string', `${locale} missing ${key}`);
      assert.ok(data[key].trim().length > 0, `${locale} empty ${key}`);
    }
    const names = Object.keys(data);
    assert.deepEqual(names, [...names].sort(), `${locale} keys must remain sorted`);
  }
});
