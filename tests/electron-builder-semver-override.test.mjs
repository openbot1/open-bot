import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { summarizeNpmAuditReport } from '../.github/scripts/check-semver-audit.mjs';

const rootPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const desktopPackage = JSON.parse(readFileSync(new URL('../apps/desktop/package.json', import.meta.url), 'utf8'));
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

test('remaining glob advisory is confined to the dev-only Electron Builder toolchain', () => {
  assert.equal(desktopPackage.devDependencies?.['electron-builder'], '^26.18.0');
  assert.equal(
    desktopPackage.dependencies?.['electron-builder'],
    undefined,
    'Electron Builder must remain a packaging-only devDependency',
  );

  const globEntries = Object.entries(lock.packages ?? {}).filter(([path]) => (
    path === 'node_modules/glob' || path.endsWith('/node_modules/glob')
  ));
  assert.ok(globEntries.length > 0, 'the audited lockfile must retain an explicit glob resolution');
  for (const [path, entry] of globEntries) {
    assert.equal(entry.dev, true, `${path} must not enter the production dependency graph`);
  }

  assert.equal(lock.packages?.['node_modules/glob']?.version, '7.2.3');
  const buildToolPaths = [
    'node_modules/@electron/asar',
    'node_modules/@electron/universal',
    'node_modules/app-builder-lib',
    'node_modules/dmg-builder',
    'node_modules/electron-builder',
    'node_modules/electron-builder-squirrel-windows',
    'node_modules/electron-winstaller',
    'node_modules/rimraf',
    'node_modules/temp',
  ];
  for (const path of buildToolPaths) {
    assert.equal(lock.packages?.[path]?.dev, true, `${path} must remain dev-only`);
  }

  assert.equal(lock.packages?.['node_modules/@electron/asar']?.dependencies?.glob, '^7.1.6');
  assert.equal(lock.packages?.['node_modules/rimraf']?.dependencies?.glob, '^7.1.3');
  assert.equal(lock.packages?.['node_modules/app-builder-lib']?.dependencies?.['@electron/asar'], '3.4.1');
  assert.equal(lock.packages?.['node_modules/electron-winstaller']?.dependencies?.temp, '^0.9.0');
  assert.equal(lock.packages?.['node_modules/temp']?.dependencies?.rimraf, '~2.6.2');
});

test('Electron Builder compatibility workflow runs the semver audit guard', () => {
  assert.ok(workflow.includes('tests/electron-builder-semver-override.test.mjs'));
  assert.ok(workflow.includes('.github/scripts/check-semver-audit.mjs'));
});
