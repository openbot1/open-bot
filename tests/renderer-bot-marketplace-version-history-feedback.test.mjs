import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const component = readFileSync(
  new URL('../apps/desktop/src/renderer/components/BotMarketplaceView.tsx', import.meta.url),
  'utf8',
);
const readHandler = component.slice(
  component.indexOf('async function loadEntryVersions'),
  component.indexOf('async function handleInstallToWorkspace', component.indexOf('async function loadEntryVersions')),
);
const versionPanel = component.slice(
  component.indexOf('{expandedVersionsId === entry.id && ('),
  component.indexOf('\n            )}', component.indexOf('{expandedVersionsId === entry.id && (')) + 14,
);

test('version history distinguishes loading, empty success, and failed reads', () => {
  assert.match(readHandler, /setVersionLoadStatus\(\(prev\) => \(\{ \.\.\.prev, \[entry\.id\]: 'loading' \}\)\)/);
  assert.match(readHandler, /if \(!versions\) \{\s*setVersionLoadStatus[\s\S]*?'error'/);
  assert.match(readHandler, /setVersionsByEntry\(\(prev\) => \(\{ \.\.\.prev, \[entry\.id\]: versions \}\)\)/);
  assert.match(versionPanel, /versionLoadStatus\[entry\.id\] === 'loading'/);
  assert.match(versionPanel, /versionLoadStatus\[entry\.id\] === 'error'/);
  assert.match(versionPanel, /!versionLoadStatus\[entry\.id\] && versionsByEntry\[entry\.id\]\?\.length === 0/);
});

test('version-history retry starts a new generation and has an accessible error action', () => {
  assert.match(readHandler, /const requestId = \(versionsGeneration\.current\[entry\.id\] \?\? 0\) \+ 1/);
  assert.match(readHandler, /versionsGeneration\.current\[entry\.id\] = requestId/);
  assert.match(versionPanel, /role="alert"/);
  assert.match(versionPanel, /onClick=\{\(\) => void loadEntryVersions\(entry\)\}/);
  assert.match(versionPanel, /botMarketplace\.retryVersions/);
});

test('closing the version panel invalidates the request and clears transient status', () => {
  const toggle = component.slice(
    component.indexOf('async function handleToggleVersions'),
    component.indexOf('async function handleInstallToWorkspace'),
  );
  assert.match(toggle, /if \(expandedVersionsId === entry\.id\) \{[\s\S]*?versionsGeneration\.current\[entry\.id\] = \(versionsGeneration\.current\[entry\.id\] \?\? 0\) \+ 1/);
  assert.match(toggle, /delete next\[entry\.id\]/);
  assert.match(toggle, /setExpandedVersionsId\(null\)/);
});

test('all shipped locales define the three version-history feedback keys', () => {
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const data = JSON.parse(readFileSync(
      new URL(`../apps/desktop/src/renderer/i18n/locales/${locale}.json`, import.meta.url),
      'utf8',
    ));
    for (const key of [
      'botMarketplace.retryVersions',
      'botMarketplace.versionsLoadError',
      'botMarketplace.versionsLoading',
    ]) {
      assert.equal(typeof data[key], 'string', `${locale} missing ${key}`);
      assert.ok(data[key].trim().length > 0, `${locale} has empty ${key}`);
    }
  }
});
