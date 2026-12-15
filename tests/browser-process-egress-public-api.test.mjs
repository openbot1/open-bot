import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const v1 = fs.readFileSync(path.join(root, 'packages/tools/src/browserAutomation.ts'), 'utf8');
const v2 = fs.readFileSync(path.join(root, 'packages/tools/src/browserV2/driverV2.ts'), 'utf8');
const index = fs.readFileSync(path.join(root, 'packages/tools/src/index.ts'), 'utf8');
const browserV2Index = fs.readFileSync(path.join(root, 'packages/tools/src/browserV2/index.ts'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'packages/tools/package.json'), 'utf8'));

test('test-only browser launchers stay out of public options and package barrels', () => {
  const v1Options = v1.slice(v1.indexOf('export interface BrowserAutomationOptions'), v1.indexOf('type ResolvedBrowserOptions'));
  const v2Options = v2.slice(v2.indexOf('export interface BrowserV2Options'), v2.indexOf('export interface BrowserV2StepRecord'));
  assert.doesNotMatch(v1Options, /createBrowser\\s*\\?/);
  assert.doesNotMatch(v2Options, /createBrowser\\s*\\?/);

  for (const testOnlyFactory of [
    'createBrowserSessionForTesting',
    'createBrowserV2SessionForTesting',
    'createBrowserV2ToolsSessionForTesting',
  ]) {
    assert.doesNotMatch(index, new RegExp(`\\\\b${testOnlyFactory}\\\\b`), `${testOnlyFactory} must not be exported from the package root`);
    assert.doesNotMatch(browserV2Index, new RegExp(`\\\\b${testOnlyFactory}\\\\b`), `${testOnlyFactory} must not be exported from the Browser V2 barrel`);
  }

  assert.deepEqual(Object.keys(pkg.exports ?? {}), ['.'], 'package exports must expose only the guarded root entry');
  assert.equal(pkg.exports['.'].types, './dist/index.d.ts');
  assert.equal(pkg.exports['.'].import, './dist/index.js');
  assert.equal(pkg.exports['.'].require, './dist/index.js');
  assert.equal(pkg.exports['.'].default, './dist/index.js');
});
