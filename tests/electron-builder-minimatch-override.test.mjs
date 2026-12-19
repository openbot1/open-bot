import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { summarizeNpmAuditReport } from '../.github/scripts/check-minimatch-audit.mjs';

const rootPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('minimatch v26 security override is scoped only to the vulnerable 10.x edge', () => {
  assert.deepEqual(rootPackage.overrides, {
    'minimatch@^10.2.5': '^11.0.1',
    'minimatch@^9.0.3': '^11.0.1',
    'app-builder-lib': { tar: '^8.1.9', semver: '^7.8.6' },
    '@electron/rebuild': { 'node-gyp': '^13.2.0' },
  });
  const minimatchEntries = Object.entries(lock.packages ?? {}).filter(([path]) => path === 'node_modules/minimatch' || path.endsWith('/node_modules/minimatch'));
  assert.ok(minimatchEntries.length > 0);
  assert.ok(minimatchEntries.every(([, entry]) => { const major = Number(entry.version?.split('.')[0]); return major < 7 || major >= 11; }), 'no minimatch 7.x–10.x copy may remain vulnerable');
  assert.equal(lock.packages?.['node_modules/@electron/asar/node_modules/minimatch']?.version, '3.1.5');
  assert.match(lock.packages?.['node_modules/@electron/universal/node_modules/minimatch']?.version ?? '', /^11\./, 'the universal edge must resolve to patched minimatch 11');
  assert.equal(lock.packages?.['node_modules/filelist/node_modules/minimatch']?.version, '5.1.9');
  assert.equal(lock.packages?.['node_modules/glob/node_modules/minimatch']?.version, '3.1.5');
  assert.equal(lock.packages?.['node_modules/brace-expansion']?.version, '5.0.12');
});

test('app-builder FileMatcher API remains compatible with patched minimatch', async () => {
  // Resolve minimatch from app-builder-lib's own dependency context. The
  // security override is intentionally scoped below app-builder-lib, so
  // a root-level import would test a dependency that the package does not use.
  const localRequire = createRequire(import.meta.url);
  const appBuilderEntry = localRequire.resolve('app-builder-lib');
  const appBuilderRequire = createRequire(appBuilderEntry);
  const minimatchEntry = appBuilderRequire.resolve('minimatch');
  const { Minimatch } = await import(pathToFileURL(minimatchEntry).href);
  const braces = new Minimatch('**/*.{js,ts}', { dot: true });
  assert.equal(braces.match('src/index.ts'), true);
  assert.equal(braces.match('src/index.js'), true);
  assert.equal(braces.match('src/index.json'), false);
  const excluded = new Minimatch('!**/*.test.ts', { dot: true });
  assert.equal(excluded.negate, true);
  assert.equal(excluded.match('src/index.test.ts'), false);
  assert.equal(excluded.match('src/index.ts'), true);
  const partial = new Minimatch('**/resources/**', { dot: true });
  assert.equal(partial.match('app/resources', true), true);
  assert.ok(Array.isArray(braces.set));
});

test('focused minimatch audit guard reports unrelated advisories without masking them', () => {
  const report = { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 12, high: 1, critical: 0, total: 13 } }, vulnerabilities: { tar: { severity: 'high' } } };
  assert.deepEqual(summarizeNpmAuditReport(report), { counts: { info: 0, low: 0, moderate: 12, high: 1, critical: 0, total: 13 }, minimatchAdvisory: null });
});

test('focused minimatch audit guard fails when the scoped GHSA returns', () => {
  const report = { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 1, total: 1 } }, vulnerabilities: { minimatch: { via: [{ url: 'https://github.com/advisories/GHSA-g3hv-75wg-m249', source: 1 }] } } };
  assert.throws(() => summarizeNpmAuditReport(report), /GHSA-g3hv-75wg-m249/);
});

test('focused minimatch audit guard fails closed on incomplete reports', () => {
  assert.throws(() => summarizeNpmAuditReport({}), /complete JSON vulnerability report/);
});

test('Linux CI runs the minimatch audit guard before platform tests', () => {
  const start = workflow.indexOf('      - name: Verify minimatch has no v26 audit advisory');
  const end = workflow.indexOf('\n      - name: Platform tests', start);
  assert.ok(start >= 0 && end > start);
  const step = workflow.slice(start, end);
  assert.match(step, /if: runner\.os == 'Linux'/);
  assert.match(step, /npm audit --json/);
  assert.match(step, /check-minimatch-audit\.mjs/);
});
