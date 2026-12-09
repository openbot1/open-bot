import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
