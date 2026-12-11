import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';

import { launchPlaywrightBrowser } from '../packages/tools/dist/browserAutomation.js';
import { launchPlaywrightBrowserV2 } from '../packages/tools/dist/browserV2/driverV2.js';

const v1Source = readFileSync(
  new URL('../packages/tools/src/browserAutomation.ts', import.meta.url),
  'utf8',
);
const v2Source = readFileSync(
  new URL('../packages/tools/src/browserV2/driverV2.ts', import.meta.url),
  'utf8',
);
const gateSource = readFileSync(
  new URL('../packages/tools/src/browserProcessEgressBoundary.ts', import.meta.url),
  'utf8',
);
const toolsIndexSource = readFileSync(
  new URL('../packages/tools/src/index.ts', import.meta.url),
  'utf8',
);
const toolsPackage = JSON.parse(readFileSync(
  new URL('../packages/tools/package.json', import.meta.url),
  'utf8',
));


const unavailable = /Browser automation is disabled: no verified OS-level process-tree TCP\/UDP egress boundary is installed/;

test('default Browser v1 and v2 launchers fail closed without starting the proxy or Chromium', async () => {
  await assert.rejects(
    () => launchPlaywrightBrowser({ headless: true }),
    unavailable,
  );
  await assert.rejects(
    () => launchPlaywrightBrowserV2({ headless: true }),
    unavailable,
  );
});

test('both production launch paths enforce the non-configurable gate before proxy startup', () => {
  assert.ok(v1Source.includes("from './browserProcessEgressBoundary'"));
  assert.ok(v2Source.includes("from '../browserProcessEgressBoundary'"));
  for (const [name, source] of [['v1', v1Source], ['v2', v2Source]]) {
    assert.match(
      source,
      /assertBrowserProcessEgressBoundaryReady\(\);\s*const egressProxy = await startBrowserEgressProxy/,
      name + ' must refuse before opening the proxy listener',
    );
  }
  assert.match(gateSource, /throw new Error\([\s\S]*process-tree TCP\/UDP egress boundary is installed/);
  assert.doesNotMatch(gateSource, /process\.env|NODE_ENV|ALLOW_BROWSER/i);
});

test('public Browser V1/V2 options cannot inject a launcher around the fail-closed gate', () => {
  const v1Options = v1Source.match(/export interface BrowserAutomationOptions \{[\s\S]*?^\}/m)?.[0] ?? '';
  const v2Options = v2Source.match(/export interface BrowserV2Options \{[\s\S]*?^\}/m)?.[0] ?? '';
  assert.ok(v1Options, 'BrowserAutomationOptions must remain discoverable');
  assert.ok(v2Options, 'BrowserV2Options must remain discoverable');
  assert.doesNotMatch(v1Options, /createBrowser|BrowserLauncher/);
  assert.doesNotMatch(v2Options, /createBrowser|BrowserV2Launcher/);

  assert.match(
    v1Source,
    /if \(!state\.testLauncher\) assertBrowserProcessEgressBoundaryReady\(\);\s*const launcher = state\.testLauncher \?\? launchPlaywrightBrowser/,
    'V1 must enforce the gate at session launcher selection',
  );
  assert.match(
    v2Source,
    /if \(!this\.testLauncher\) assertBrowserProcessEgressBoundaryReady\(\);\s*const launcher = this\.testLauncher \?\? launchPlaywrightBrowserV2/,
    'V2 must enforce the gate at session launcher selection',
  );

  assert.doesNotMatch(toolsIndexSource, /createBrowserSessionForTesting|createBrowserV2SessionForTesting|createBrowserV2ToolsSessionForTesting/);
});

test('the published tools package root loads public exports through ESM and CommonJS', async () => {
  const esmTools = await import('@open-bot/tools');
  const require = createRequire(import.meta.url);
  const commonJsTools = require('@open-bot/tools');

  for (const [loader, tools] of [['ESM', esmTools], ['CommonJS', commonJsTools]]) {
    assert.equal(typeof tools.createDefaultTools, 'function', loader + ' root must expose createDefaultTools');
    assert.equal(typeof tools.createBrowserV2Tools, 'function', loader + ' root must expose createBrowserV2Tools');
    assert.equal('createBrowserV2SessionForTesting' in tools, false, loader + ' root must not expose internal test factories');
  }
});

test('the published tools package blocks internal deep imports for ESM and CommonJS', () => {
  assert.deepEqual(Object.keys(toolsPackage.exports).sort(), ['.', './package.json']);
  assert.match(import.meta.resolve('@open-bot/tools'), /dist\/index\.js$/);

  const require = createRequire(import.meta.url);
  assert.match(require.resolve('@open-bot/tools'), /dist\/index\.js$/);

  for (const subpath of [
    'dist/browserAutomation.js',
    'dist/browserV2/driverV2.js',
    'dist/browserV2Tools.js',
  ]) {
    assert.throws(
      () => import.meta.resolve('@open-bot/tools/' + subpath),
      { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' },
      'ESM package deep import must be blocked: ' + subpath,
    );
    assert.throws(
      () => require.resolve('@open-bot/tools/' + subpath),
      { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' },
      'CommonJS package deep import must be blocked: ' + subpath,
    );
  }
});
