/**
 * Test-only adapters for Browser fixture launchers.
 *
 * Production modules intentionally keep their fake-launcher constructors
 * module-private. The test runner makes short-lived CommonJS copies of the
 * compiled modules and exposes only those private factories to this process.
 * These adapter files are written beside dist modules for normal relative
 * dependency resolution and are removed when the test process exits. They are
 * never part of the package source/build or the packaged Electron app.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const toolsDist = join(repoRoot, 'packages', 'tools', 'dist');
const suffix = `test-adapter-${process.pid}-${randomBytes(5).toString('hex')}`;

const v1Source = join(toolsDist, 'browserAutomation.js');
const v2Source = join(toolsDist, 'browserV2', 'driverV2.js');
const v2ToolsSource = join(toolsDist, 'browserV2Tools.js');

const v1Adapter = join(toolsDist, `browserAutomation.${suffix}.cjs`);
const v2Adapter = join(toolsDist, 'browserV2', `driverV2.${suffix}.cjs`);
const v2ToolsAdapter = join(toolsDist, `browserV2Tools.${suffix}.cjs`);

const created = [];

function createAdapter(sourcePath, outputPath, transform, appendedExports) {
  let source = readFileSync(sourcePath, 'utf8');
  if (transform) source = transform(source);
  writeFileSync(outputPath, `${source}\n\n${appendedExports}\n`, { encoding: 'utf8', flag: 'wx' });
  created.push(outputPath);
}

createAdapter(
  v1Source,
  v1Adapter,
  null,
  'exports.createBrowserSessionForTesting = createBrowserSessionForTestingInternal;',
);

createAdapter(
  v2Source,
  v2Adapter,
  null,
  'exports.createBrowserV2SessionForTesting = createBrowserV2SessionForTestingInternal;',
);

const driverRequirePattern = /require\((["'])\.\/browserV2\/driverV2(?:\.js)?\1\)/;
export function rewriteBrowserV2DriverImport(source, replacementPath) {
  if (!driverRequirePattern.test(source)) {
    throw new Error('Compiled BrowserV2Tools module no longer has a supported driverV2 require; update the test adapter.');
  }
  const globalPattern = new RegExp(driverRequirePattern.source, 'g');
  return source.replace(globalPattern, (_match, quote) => `require(${quote}${replacementPath}${quote})`);
}

createAdapter(
  v2ToolsSource,
  v2ToolsAdapter,
  (source) => rewriteBrowserV2DriverImport(source, `./browserV2/driverV2.${suffix}.cjs`),
  [
    'const browserV2TestDriver = require("./browserV2/driverV2.' + suffix + '.cjs");',
    'exports.createBrowserV2ToolsSessionForTesting = (opts, launcher) => {',
    '  const session = browserV2TestDriver.createBrowserV2SessionForTesting(opts, launcher);',
    '  return createBrowserV2ToolsSessionInternal(opts, session);',
    '};',
  ].join('\n'),
);

const require = createRequire(import.meta.url);
const v1Fixtures = require(v1Adapter);
const v2Fixtures = require(v2Adapter);
const v2ToolFixtures = require(v2ToolsAdapter);

export const createBrowserSessionForTesting = v1Fixtures.createBrowserSessionForTesting;
export const createBrowserV2SessionForTesting = v2Fixtures.createBrowserV2SessionForTesting;
export const createBrowserV2ToolsSessionForTesting = v2ToolFixtures.createBrowserV2ToolsSessionForTesting;

process.once('exit', () => {
  for (const file of created) {
    try { unlinkSync(file); } catch { /* test-only temporary adapter already removed */ }
  }
});
