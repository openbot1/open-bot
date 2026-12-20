import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { createBrowserTools, BROWSER_TOOLS, createBrowserV2Tools, BROWSER_V2_TOOLS, createBrowserV2ToolsSession, PlaywrightMcpServer } from '../packages/tools/dist/index.js';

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

test('default Browser v1 and v2 launchers fail closed without starting Chromium', async () => {
  await assert.rejects(
    () => launchPlaywrightBrowser({ headless: true }),
    unavailable,
  );
  await assert.rejects(
    () => launchPlaywrightBrowserV2({ headless: true }),
    unavailable,
  );
});

test('both production launch paths enforce the non-configurable gate before Chromium startup', () => {
  assert.ok(v1Source.includes("from './browserProcessEgressBoundary'"));
  assert.ok(v2Source.includes("from '../browserProcessEgressBoundary'"));
  for (const [name, source] of [['v1', v1Source], ['v2', v2Source]]) {
    assert.match(
      source,
      /assertBrowserProcessEgressBoundaryReady\(\);\s*let browser/,
      name + ' must refuse before Chromium can be launched',
    );
  }
  assert.ok(gateSource.includes('available: false'));
  assert.ok(gateSource.includes('BROWSER_EGRESS_UNAVAILABLE_REASON'));
  assert.ok(gateSource.includes('process-tree TCP/UDP egress boundary is installed.'));
  assert.ok(gateSource.includes('throw new Error(getBrowserProcessEgressBoundaryStatus().reason);'));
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

test('the tools package root loads public exports through ESM and CommonJS', async () => {
  const esmModule = await import('@open-bot/tools');
  const esmTools = esmModule.default ?? esmModule;
  const require = createRequire(import.meta.url);
  const commonJsModule = require('@open-bot/tools');
  const commonJsTools = commonJsModule.default ?? commonJsModule;

  for (const [loader, tools] of [['ESM', esmTools], ['CommonJS', commonJsTools]]) {
    assert.equal(typeof tools.createDefaultTools, 'function', loader + ' root must expose createDefaultTools');
    assert.equal(typeof tools.createBrowserV2Tools, 'function', loader + ' root must expose createBrowserV2Tools');
    assert.equal(typeof tools.createBrowserSession, 'function');
    assert.equal(typeof tools.createBrowserV2Session, 'function');
    assert.equal(typeof tools.createBrowserV2ToolsSession, 'function');
    assert.equal(tools.createBrowserSessionForTesting, undefined);
    assert.equal(tools.createBrowserV2SessionForTesting, undefined);
    assert.equal(tools.createBrowserV2ToolsSessionForTesting, undefined);
  }
});

test('the published tools package blocks deep imports for ESM and CommonJS', async () => {
  assert.deepEqual(Object.keys(toolsPackage.exports).sort(), ['.']);
  assert.ok(import.meta.resolve('@open-bot/tools').endsWith('/dist/index.js'));
  const require = createRequire(import.meta.url);
  assert.ok(require.resolve('@open-bot/tools').endsWith('/dist/index.js'));

  for (const subpath of [
    'dist/browserAutomation.js',
    'dist/browserV2/driverV2.js',
    'dist/browserV2Tools.js',
    'package.json',
  ]) {
    const specifier = '@open-bot/tools/' + subpath;
    await assert.rejects(
      () => import(specifier),
      (error) => error?.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      'ESM package deep import must be blocked: ' + subpath,
    );
    assert.throws(
      () => require(specifier),
      { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' },
      'CommonJS package deep import must be blocked: ' + subpath,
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

test('public Browser v2 factory and default tool list fail closed before Chromium launch', async () => {
  const entrypoints = [
    ['createBrowserV2Tools()', createBrowserV2Tools()],
    ['BROWSER_V2_TOOLS', BROWSER_V2_TOOLS],
  ];
  const context = { workspaceDir: process.cwd(), botId: 'test-bot' };

  for (const [label, tools] of entrypoints) {
    const navigate = tools.find((tool) => tool.definition.name === 'browser_v2_navigate');
    assert.ok(navigate, `${label} must expose browser_v2_navigate`);
    const result = await navigate.execute(
      { url: 'data:text/html,<title>local</title>' },
      context,
    );
    assert.match(result, unavailable, `${label} must refuse Browser launch without process containment`);
  }
});

test('Browser v1 and v2 status tools report unavailable instead of a normal closed session', async () => {
  const v1Tools = createBrowserTools();
  const v1Status = v1Tools.find((tool) => tool.definition.name === 'browser_status');
  assert.ok(v1Status, 'Browser v1 must expose its read-only status tool');
  const v1Result = JSON.parse(await v1Status.execute({}, { workspaceDir: process.cwd(), botId: 'test-bot' }));
  assert.equal(v1Result.available, false);
  assert.equal(v1Result.status, 'disabled');
  assert.equal(v1Result.open, false);
  assert.match(v1Result.reason, unavailable);

  const v2Entrypoints = [
    ['createBrowserV2Tools()', createBrowserV2Tools()],
    ['BROWSER_V2_TOOLS', BROWSER_V2_TOOLS],
  ];
  for (const [label, tools] of v2Entrypoints) {
    const status = tools.find((tool) => tool.definition.name === 'browser_v2_status');
    assert.ok(status, label + ' must expose its read-only status tool');
    const summary = await status.execute({}, { workspaceDir: process.cwd(), botId: 'test-bot' });
    assert.match(summary, /Availability: disabled/);
    assert.match(summary, unavailable);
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

test('public Browser v1 factory and default tool list fail closed before Chromium launch', async () => {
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



test('the complete tools source tree has no Chromium launcher outside the two gated production launchers', () => {
  const sourceRoot = join(dirname(fileURLToPath(import.meta.url)), '../packages/tools/src');
  const sourceFiles = [];
  const extensions = ['.ts', '.tsx', '.js', '.mjs', '.cjs'];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) walk(fullPath);
      else if (extensions.some((extension) => entry.name.endsWith(extension))) sourceFiles.push(fullPath);
    }
  };
  walk(sourceRoot);

  const runtimePackages = ['playwright', 'playwright-core', 'puppeteer', 'puppeteer-core'];
  const importOwners = [];
  const launchOwners = [];
  const contents = new Map();

  for (const file of sourceFiles) {
    const text = readFileSync(file, 'utf8');
    const relativePath = relative(sourceRoot, file).split(sep).join('/');
    contents.set(relativePath, text);
    const importsBrowserRuntime = runtimePackages.some((name) =>
      [
        "from '" + name + "'",
        'from "' + name + '"',
        "require('" + name + "')",
        'require("' + name + '")',
        "import('" + name + "')",
        'import("' + name + '")',
      ].some((needle) => text.includes(needle)),
    );
    if (importsBrowserRuntime) importOwners.push(relativePath);
    if (['chromium.launch(', 'firefox.launch(', 'webkit.launch('].some((needle) => text.includes(needle))) {
      launchOwners.push(relativePath);
    }
  }

  const expected = ['browserAutomation.ts', 'browserV2/driverV2.ts'];
  assert.deepEqual(importOwners.sort(), expected, 'only the two reviewed launcher modules may import a browser automation runtime');
  assert.deepEqual(launchOwners.sort(), expected, 'every direct Chromium launch must stay in a reviewed launcher module');

  for (const path of expected) {
    const text = contents.get(path) ?? '';
    const guard = text.indexOf('assertBrowserProcessEgressBoundaryReady();');
    const launch = text.indexOf('chromium.launch(');
    assert.ok(guard >= 0 && launch > guard, path + ' must synchronously assert the native egress gate before launching Chromium');
    assert.ok(
      text.includes("from './browserProcessEgressBoundary'") || text.includes("from '../browserProcessEgressBoundary'"),
      path + ' must import the shared fail-closed boundary',
    );
  }
});
