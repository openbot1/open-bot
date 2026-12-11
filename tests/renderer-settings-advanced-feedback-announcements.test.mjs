import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SettingsAdvancedTab.tsx'),
  'utf8',
);
const SETTINGS = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/SettingsView.tsx'),
  'utf8',
);

test('Advanced Settings loading states are polite atomic status updates', () => {
  for (const id of ['dream-loading', 'perf-loading', 'plugins-loading', 'hooks-loading', 'api-loading']) {
    assert.match(
      VIEW,
      new RegExp(`<p className="hint" role="status" aria-live="polite" aria-atomic="true" data-testid="${id}">`),
      `${id} must be announced as a status update`,
    );
  }
});

test('Advanced Settings errors are exposed as atomic alerts', () => {
  for (const [id, expression] of [
    ['dream-error', 'dreamError'],
    ['perf-error', 'perfError'],
    ['plugins-error', 'pluginsError'],
    ['hooks-error', 'hooksError'],
    ['api-error', 'apiError'],
    ['webhooks-error', 'webhooksError'],
  ]) {
    assert.match(
      VIEW,
      new RegExp(`<p className="error" role="alert" aria-atomic="true" data-testid="${id}">\\{${expression}\\}</p>`),
      `${id} must be exposed as an atomic alert`,
    );
  }
});

test('Advanced Settings success feedback is a polite atomic status update', () => {
  assert.match(
    VIEW,
    /<p className="success" role="status" aria-live="polite" aria-atomic="true" data-testid="plugins-notice">\{pluginNotice\}<\/p>/,
  );
  assert.match(
    VIEW,
    /\{apiSaved && <p className="success" role="status" aria-live="polite" aria-atomic="true" data-testid="api-saved">\{t\('settings\.apiSaved'\)\}<\/p>\}/,
  );
});

test('Announcements preserve existing Advanced Settings retry and refresh actions', () => {
  assert.match(VIEW, /data-testid="dream-retry" onClick=\{\(\) => void reloadDream\(\)\}/);
  assert.match(VIEW, /data-testid="perf-retry" onClick=\{\(\) => void loadPerf\(\)\}/);
  assert.match(VIEW, /data-testid="plugins-retry" onClick=\{\(\) => void loadPlugins\(\)\}/);
  assert.match(VIEW, /data-testid="hooks-retry" onClick=\{\(\) => void reloadHooks\(\)\}/);
  assert.match(VIEW, /data-testid="api-retry" onClick=\{\(\) => void reloadApi\(\)\}/);
});


test('Advanced Settings webhook errors expose a retry control and refresh feedback state', () => {
  assert.match(
    VIEW,
    /data-testid="webhooks-retry" disabled=\{apiLoading\} onClick=\{\(\) => void reloadApi\(\)\}/,
  );
  assert.match(
    SETTINGS,
    /const reloadApi = async \(\) => \{\s*setApiLoading\(true\);\s*setApiError\(''\);\s*setWebhooksError\(''\);\s*try \{\s*await loadApi\(\);\s*\} finally \{\s*setApiLoading\(false\);\s*\}\s*\};/,
  );
  assert.match(SETTINGS, /apiLoading, reloadApi, webhooksError,/);
});
