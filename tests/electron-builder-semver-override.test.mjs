import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { summarizeNpmAuditReport } from '../.github/scripts/check-semver-audit.mjs';

const rootPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../.github/workflows/ci-electron-builder-tar8-compat.yml', import.meta.url), 'utf8');

test('Electron Builder resolves its semver edge to the patched 7.8.6 release', () => {
  assert.equal(rootPackage.overrides?.['app-builder-lib']?.semver, '^7.8.6');
  assert.equal(
    lock.packages?.['node_modules/app-builder-lib']?.dependencies?.semver,
    '~7.7.3',
    'keep the upstream app-builder-lib semver range unchanged',
  );
  assert.deepEqual(
    {
      version: lock.packages?.['node_modules/app-builder-lib/node_modules/semver']?.version,
      resolved: lock.packages?.['node_modules/app-builder-lib/node_modules/semver']?.resolved,
      integrity: lock.packages?.['node_modules/app-builder-lib/node_modules/semver']?.integrity,
    },
    {
      version: '7.8.6',
      resolved: 'https://registry.npmjs.org/semver/-/semver-7.8.6.tgz',
      integrity: 'sha512-9lpSSU4Mly3mrtruwLs1eLK6+gzbzqeBFwRNjIjE+9LuDpWdYctrQlQ3ej1Ilgi7gknpsTRnPoLP8DpCHqHIJw==',
    },
  );
});

test('focused audit guard rejects GHSA-rfgr-cjwv-66j6 and reports unrelated findings', () => {
  const base = {
    metadata: {
      vulnerabilities: { info: 0, low: 0, moderate: 10, high: 0, critical: 0, total: 10 },
    },
    vulnerabilities: {
      glob: { severity: 'moderate' },
      semver: { via: [{ source: 1253088, url: 'https://github.com/advisories/GHSA-rfgr-cjwv-66j6' }] },
    },
  };
  assert.throws(
    () => summarizeNpmAuditReport(base),
    /GHSA-rfgr-cjwv-66j6/,
  );

  const afterFix = {
    ...base,
    vulnerabilities: {
      glob: base.vulnerabilities.glob,
      semver: undefined,
    },
  };
  assert.deepEqual(summarizeNpmAuditReport(afterFix), {
    counts: { info: 0, low: 0, moderate: 10, high: 0, critical: 0, total: 10 },
    semverAdvisory: null,
  });
});

test('Electron Builder compatibility workflow runs the semver audit guard', () => {
  assert.ok(workflow.includes('tests/electron-builder-semver-override.test.mjs'));
  assert.ok(workflow.includes('.github/scripts/check-semver-audit.mjs'));
});
