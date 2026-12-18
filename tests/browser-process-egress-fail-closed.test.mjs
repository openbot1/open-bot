import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import { createBrowserTools, BROWSER_TOOLS, createBrowserV2ToolsSession, PlaywrightMcpServer } from '../packages/tools/dist/index.js';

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

const unavailable = /Browser automation is disabled: no verified OS-level process-tree TCP\/UDP egress boundary is installed/;
const toolsPackage = JSON.parse(readFileSync(new URL('../packages/tools/package.json', import.meta.url), 'utf8'));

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

test('the tools package root keeps production Browser factories public but not test-only factories', async () => {
  const publicToolsModule = await import('@open-bot/tools');
  // Node may expose a CommonJS workspace package through the default export
  // when its nearest package.json does not declare type: module.
  const publicTools = publicToolsModule.default ?? publicToolsModule;

  assert.equal(typeof publicTools.createBrowserSession, 'function');
  assert.equal(typeof publicTools.createBrowserV2Session, 'function');
  assert.equal(typeof publicTools.createBrowserV2ToolsSession, 'function');

  assert.equal(publicTools.createBrowserSessionForTesting, undefined);
  assert.equal(publicTools.createBrowserV2SessionForTesting, undefined);
  assert.equal(publicTools.createBrowserV2ToolsSessionForTesting, undefined);
});

test('the tools package blocks deep imports into compiled Browser test-only launcher helpers', async () => {
  const internalSubpaths = [
    '@open-bot/tools/dist/browserAutomation.js',
    '@open-bot/tools/dist/browserV2/driverV2.js',
    '@open-bot/tools/dist/browserV2Tools.js',
  ];

  for (const specifier of internalSubpaths) {
    await assert.rejects(
      () => import(specifier),
      (error) => error?.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      `internal test helper path must not be package-importable: ${specifier}`,
    );
  }
});

test('public Browser v2 tool factory refuses to launch without a verified process-egress boundary', async () => {
  const browser = createBrowserV2ToolsSession();
  try {
    const navigate = browser.tools.find((tool) => tool.definition.name === 'browser_v2_navigate');
    assert.ok(navigate, 'public Browser v2 factory must expose navigation');
    const result = await navigate.execute(
      { url: 'data:text/html,<title>local</title>' },
      { workspaceDir: process.cwd(), botId: 'test-bot' },
    );
    assert.match(result, unavailable);
    assert.equal(browser.session.isOpen(), false, 'blocked navigation must not leave a browser session open');
  } finally {
    await browser.close();
  }
});

test('default Playwright MCP server returns an isError denial before Chromium launch', async () => {
  const server = new PlaywrightMcpServer();
  try {
    const result = await server.callTool('browser_navigate', {
      url: 'data:text/html,<title>local</title>',
    });
    assert.equal(result.isError, true, 'MCP must surface a tool-level denial');
    assert.match(result.content[0]?.text ?? '', unavailable);
    assert.equal(server.session.isOpen(), false, 'MCP denial must not leave a browser session open');
  } finally {
    await server.session.close();
  }
});

test('public Browser v1 factory and default registry fail closed before Chromium launch', async () => {
  const context = { workspaceDir: process.cwd(), botId: 'test-bot' };
  const entrypoints = [
    ['createBrowserTools()', createBrowserTools()],
    ['BROWSER_TOOLS', BROWSER_TOOLS],
  ];

  for (const [label, tools] of entrypoints) {
    const navigate = tools.find((tool) => tool.definition.name === 'browser_navigate');
    assert.ok(navigate, `${label} must expose browser_navigate`);
    const result = await navigate.execute(
      { url: 'data:text/html,<title>local</title>' },
      context,
    );
    assert.match(result, unavailable, `${label} must refuse Browser launch without process containment`);
  }
});


test('the published tools package root loads public exports through ESM and CommonJS', async () => {
  const esmModule = await import('@open-bot/tools');
  const esmTools = esmModule.default ?? esmModule;
  const require = createRequire(import.meta.url);
  const commonJsModule = require('@open-bot/tools');
  const commonJsTools = commonJsModule.default ?? commonJsModule;

  for (const [loader, tools] of [['ESM', esmTools], ['CommonJS', commonJsTools]]) {
    assert.equal(typeof tools.createDefaultTools, 'function', loader + ' root must expose createDefaultTools');
    assert.equal(typeof tools.createBrowserV2Tools, 'function', loader + ' root must expose createBrowserV2Tools');
    assert.equal(tools.createBrowserSessionForTesting, undefined);
    assert.equal(tools.createBrowserV2SessionForTesting, undefined);
    assert.equal(tools.createBrowserV2ToolsSessionForTesting, undefined);
  }
});

test('the published tools package blocks internal deep imports for ESM and CommonJS', () => {
  assert.deepEqual(Object.keys(toolsPackage.exports).sort(), ['.']);
  assert.match(import.meta.resolve('@open-bot/tools'), /dist\/index\.js$/);
  const require = createRequire(import.meta.url);
  assert.match(require.resolve('@open-bot/tools'), /dist\/index\.js$/);

  for (const subpath of [
    'dist/browserAutomation.js',
    'dist/browserV2/driverV2.js',
    'dist/browserV2Tools.js',
    'package.json',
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
