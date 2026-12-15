import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { filterConnectedApps } from '../apps/desktop/src/renderer/components/settings/connectedAppsSearch.ts';

function app(id, label, options = {}) {
  return {
    app: {
      id,
      label,
      description: options.description ?? '',
      icon: '🔌',
      authType: 'none',
      source: options.source ?? 'local',
      toolkit: options.toolkit,
      vaultNamespace: options.vaultNamespace,
      vaultKey: options.vaultKey,
      tools: options.tools ?? [],
    },
    authStatus: options.authStatus ?? 'local',
    accountLabel: options.accountLabel,
    authStatusDetail: options.authStatusDetail,
    toolCap: 10,
    exposedToolCount: options.tools?.length ?? 0,
    cappedOutToolNames: [],
  };
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rendererRoot = join(root, 'apps/desktop/src/renderer');
const connectedAppsViewSource = readFileSync(join(rendererRoot, 'components/ConnectedAppsView.tsx'), 'utf8');
const searchHelperSource = readFileSync(join(rendererRoot, 'components/settings/connectedAppsSearch.ts'), 'utf8');

const statusLabel = (status) => ({
  connected: 'Connected',
  expired: 'Token expired',
  error: 'Connection error',
  local: 'Local only',
  not_connected: 'Not connected',
})[status];
const ids = (query, approvalLabel = 'needs approval') => filterConnectedApps(catalogue, query, statusLabel, approvalLabel).map((entry) => entry.app.id);

const catalogue = [
  app('notes', 'Ghi chú nội bộ', {
    description: 'Ghi và tìm ghi chú trong workspace.',
    tools: [{ name: 'notes_search', description: 'Search notes by text.', needsApproval: false }],
  }),
  app('github', 'GitHub', {
    description: 'Manage repositories and pull requests.',
    accountLabel: 'openbot-team',
    authStatus: 'expired',
    authStatusDetail: 'Token expired; reconnect to restore repository access.',
    vaultNamespace: 'github',
    vaultKey: 'token',
    tools: [{ name: 'pull_request_create', description: 'Create and review pull requests.', needsApproval: true }],
  }),
];

test('connected apps search: blank query preserves catalogue order', () => {
  assert.deepEqual(filterConnectedApps(catalogue, '', statusLabel).map((entry) => entry.app.id), ['notes', 'github']);
  assert.deepEqual(filterConnectedApps(catalogue, '   ', statusLabel).map((entry) => entry.app.id), ['notes', 'github']);
});

test('connected apps search: ignores Vietnamese diacritics and letter case', () => {
  assert.deepEqual(filterConnectedApps(catalogue, 'GHI CHU', statusLabel).map((entry) => entry.app.id), ['notes']);
});

test('connected apps search: searches app descriptions and tool names/descriptions', () => {
  assert.deepEqual(ids('repositories'), ['github']);
  assert.deepEqual(ids('review request'), ['github']);
  assert.deepEqual(ids('needs approval'), ['github']);
});

test('connected apps search: searches account labels and non-secret status detail', () => {
  assert.deepEqual(ids('openbot team'), ['github']);
  assert.deepEqual(ids('token expired'), ['github']);
  assert.deepEqual(ids('reconnect restore'), []);
});

test('connected apps search: every query token must match the same app', () => {
  assert.deepEqual(ids('notes github'), []);
  assert.deepEqual(ids('workspace search'), ['notes']);
});

test('connected apps search: Vault credential fields are never searchable', () => {
  assert.deepEqual(ids('vaultNamespace'), []);
  assert.deepEqual(ids('vaultKey'), []);
  assert.deepEqual(ids('token'), ['github']); // translated status label only, not the Vault key value
  assert.deepEqual(ids('reconnect restore'), []); // main-process status detail is not indexed
});

test("connected apps search uses each locale's translated approval label", () => {
  for (const locale of ['vi', 'en', 'es', 'fr', 'ja', 'zh']) {
    const dictionary = JSON.parse(readFileSync(join(rendererRoot, 'i18n/locales', `${locale}.json`), 'utf8'));
    const approvalLabel = dictionary['settings.appsNeedsApproval'];
    assert.equal(typeof approvalLabel, 'string', `${locale} approval label must exist`);
    assert.deepEqual(
      filterConnectedApps(catalogue, approvalLabel, statusLabel, approvalLabel).map((entry) => entry.app.id),
      ['github'],
      `${locale} approval label should find apps requiring approval`,
    );
  }
});
test('connected apps search UI is wired to the filtered result list without filtering Composio', () => {
  assert.ok(connectedAppsViewSource.includes("useState('')"), 'ConnectedAppsView owns the query state');
  assert.ok(connectedAppsViewSource.includes("filterConnectedApps(connectedApps, appsQuery, appStatusText, t('settings.appsNeedsApproval'))"), 'the full app catalogue is filtered using the localized approval label');
  assert.ok(connectedAppsViewSource.includes('data-testid="connected-apps-search"'), 'search input has a stable test id');
  assert.ok(connectedAppsViewSource.includes('value={appsQuery}'), 'search input is controlled');
  assert.ok(connectedAppsViewSource.includes('onChange={(event) => setAppsQuery(event.target.value)}'), 'typing updates the query');
  assert.ok(connectedAppsViewSource.includes('filteredApps.map((a) =>'), 'only filtered apps are rendered');
  assert.ok(connectedAppsViewSource.includes("t('settings.appsSearchNoResults'"), 'empty search results are announced');
  const resultsIndex = connectedAppsViewSource.indexOf('id="connected-apps-results"');
  const resultsEnd = connectedAppsViewSource.indexOf('</div>\n        {appTokenError', resultsIndex);
  const composioIndex = connectedAppsViewSource.indexOf('<ComposioAppsSection');
  assert.ok(resultsIndex >= 0 && resultsEnd > resultsIndex, 'filtered app result container closes before the existing app error row');
  assert.ok(composioIndex > resultsEnd, 'Composio integration is mounted after the complete filtered app list, not inside it');
});

test('connected apps search indexes user-visible metadata only', () => {
  assert.ok(searchHelperSource.includes('entry.app.label'));
  assert.ok(searchHelperSource.includes('tool.description'));
  assert.ok(searchHelperSource.includes('entry.accountLabel'));
  assert.doesNotMatch(searchHelperSource, /vaultNamespace|vaultKey|apiKey|clientSecret|accessToken|authStatusDetail/);
});

test('connected apps search strings exist in every supported locale', () => {
  for (const locale of ['vi', 'en', 'es', 'fr', 'ja', 'zh']) {
    const dictionary = JSON.parse(readFileSync(join(rendererRoot, 'i18n/locales', `${locale}.json`), 'utf8'));
    for (const key of [
      'settings.appsSearchLabel',
      'settings.appsSearchPlaceholder',
      'settings.appsSearchMatches',
      'settings.appsSearchNoResults',
    ]) {
      assert.equal(typeof dictionary[key], 'string', `${locale}.json is missing ${key}`);
      assert.ok(dictionary[key].length > 0, `${locale}.json has an empty ${key}`);
    }
  }
});


test('connected apps search control is labelled and announces result changes accessibly', () => {
  assert.ok(connectedAppsViewSource.includes('htmlFor="connected-apps-search"'), 'search input has a programmatic label');
  assert.ok(connectedAppsViewSource.includes('id="connected-apps-search"'), 'label target is stable');
  assert.ok(connectedAppsViewSource.includes('aria-controls="connected-apps-results"'), 'input identifies its result region');
  assert.ok(connectedAppsViewSource.includes('role="status"'), 'match/no-match feedback is a status message');
  assert.ok(connectedAppsViewSource.includes('aria-live="polite"'), 'result changes are announced without interrupting');
  assert.ok(connectedAppsViewSource.includes('aria-atomic="true"'), 'the complete status message is announced');
  assert.ok(connectedAppsViewSource.includes('data-testid="connected-apps-search-status"'), 'status feedback is directly testable');
});
