/**
 * Workspace Manager async status accessibility contract.
 *
 * The grid exposes its busy state. A persistent polite live region outside
 * that subtree announces loading and mutations; a visible duplicate is
 * hidden from assistive tech to avoid double announcements.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const locales = ['en', 'vi', 'es', 'fr', 'ja', 'zh'];

test('workspace grid exposes async busy state and has a persistent live region outside it', () => {
  const panel = read('apps/desktop/src/renderer/components/WorkspacePanel.tsx');
  const css = read('apps/desktop/src/renderer/styles.css');
  assert.match(panel, /<section className="workspace-grid"[^>]*aria-busy=\{loading \|\| busy\}>/);
  assert.match(panel, /<div className="workspace-sr-only" role="status" aria-live="polite" aria-atomic="true">/);
  assert.match(panel, /loading \? t\('workspace\.loading'\) : busy \? t\('workspace\.operationInProgress'\) : ''/);
  assert.match(panel, /className="workspace-empty" aria-hidden="true"/);
  assert.match(panel, /\{!loading && !busy && workspaces\.length === 0 \? <p className="workspace-empty">/);
  assert.doesNotMatch(panel, /\{!loading && workspaces\.length === 0 \? <p className="workspace-empty">/);
  assert.ok(panel.indexOf('workspace-sr-only') < panel.indexOf('className="workspace-grid"'));
  assert.match(css, /\.workspace-sr-only\s*\{[\s\S]*?clip:\s*rect\(0, 0, 0, 0\)/);
});

test('workspace operation status is localized for every supported desktop locale', () => {
  for (const locale of locales) {
    const data = JSON.parse(read(`apps/desktop/src/renderer/i18n/locales/${locale}.json`));
    assert.equal(typeof data['workspace.operationInProgress'], 'string', `${locale} missing workspace.operationInProgress`);
    assert.ok(data['workspace.operationInProgress'].trim().length > 0, `${locale} empty workspace.operationInProgress`);
  }
});
