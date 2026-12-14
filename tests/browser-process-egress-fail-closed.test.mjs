import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBrowserTools, BROWSER_TOOLS, createBrowserV2ToolsSession, PlaywrightMcpServer } from '../packages/tools/dist/index.js';

import {
  createBrowserSession,
  launchPlaywrightBrowser,
} from '../packages/tools/dist/browserAutomation.js';
import {
  BrowserV2Session,
  launchPlaywrightBrowserV2,
} from '../packages/tools/dist/browserV2/driverV2.js';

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
const browserV2IndexSource = readFileSync(
  new URL('../packages/tools/src/browserV2/index.ts', import.meta.url),
  'utf8',
);

const unavailable = /Browser automation is disabled: no verified OS-level process-tree TCP\/UDP egress boundary is installed/;

test('default Browser v1 and v2 launchers reject before starting Chromium', async () => {
  await assert.rejects(() => launchPlaywrightBrowser({ headless: true }), unavailable);
  await assert.rejects(() => launchPlaywrightBrowserV2({ headless: true }), unavailable);
});

test('default Browser v1 and v2 sessions fail closed before the real launcher runs', async () => {
  const v1 = createBrowserSession();
  const v1Navigate = v1.tools.find((tool) => tool.definition.name === 'browser_navigate');
  assert.ok(v1Navigate);
  const v1Result = await v1Navigate.execute(
    { url: 'data:text/html,<title>local</title>' },
    { workspaceDir: process.cwd(), botId: 'test-bot' },
  );
  assert.match(v1Result, unavailable);
  await v1.close();

  const v2 = new BrowserV2Session();
  await assert.rejects(
    () => v2.navigate('data:text/html,<title>local</title>'),
    unavailable,
  );
  await v2.close();
});

test('the fail-closed gate is unconditional and runs before each production launcher', () => {
  assert.match(
    v1Source,
    /assertBrowserProcessEgressBoundaryReady\(\);\s*let browser;/,
    'V1 direct launcher must gate before Chromium construction',
  );
  assert.match(
    v2Source,
    /assertBrowserProcessEgressBoundaryReady\(\);\s*let browser;/,
    'V2 direct launcher must gate before Chromium construction',
  );
  assert.match(
    v1Source,
    /if \(!state\.testLauncher\) assertBrowserProcessEgressBoundaryReady\(\);\s*const launcher = state\.testLauncher \?\? launchPlaywrightBrowser/,
    'V1 session must gate before selecting its production launcher',
  );
  assert.match(
    v2Source,
    /if \(!this\.testLauncher\) assertBrowserProcessEgressBoundaryReady\(\);\s*const launcher = this\.testLauncher \?\? launchPlaywrightBrowserV2/,
    'V2 session must gate before selecting its production launcher',
  );
  assert.match(
    gateSource,
    /throw new Error\([\s\S]*process-tree TCP\/UDP egress boundary is installed/,
  );
  assert.doesNotMatch(gateSource, /process\.env|NODE_ENV|ALLOW_BROWSER/i);
});

test('production V1/V2 option contracts cannot inject a custom launcher', () => {
  const v1Options = v1Source.match(/export interface BrowserAutomationOptions \{[\s\S]*?^\}/m)?.[0] ?? '';
  const v2Options = v2Source.match(/export interface BrowserV2Options \{[\s\S]*?^\}/m)?.[0] ?? '';
  assert.ok(v1Options, 'BrowserAutomationOptions must remain discoverable');
  assert.ok(v2Options, 'BrowserV2Options must remain discoverable');
  assert.doesNotMatch(v1Options, /createBrowser|BrowserLauncher/);
  assert.doesNotMatch(v2Options, /createBrowser|BrowserV2Launcher/);
  assert.doesNotMatch(toolsIndexSource, /createBrowserSessionForTesting|createBrowserV2SessionForTesting|createBrowserV2ToolsSessionForTesting/);
  assert.doesNotMatch(browserV2IndexSource, /createBrowserV2SessionForTesting|createBrowserV2ToolsSessionForTesting/);
});


test('the tools package does not expose Browser test-launcher helpers through deep imports', async () => {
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
