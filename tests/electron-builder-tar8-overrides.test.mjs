import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rootPackage = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const lock = JSON.parse(
  readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'),
);

test('tar 8 and node-gyp 13 overrides are scoped only to Electron build tooling', () => {
  assert.deepEqual(rootPackage.overrides?.['app-builder-lib'], { tar: '^8.1.9', semver: '^7.8.6' });
  assert.deepEqual(rootPackage.overrides?.['@electron/rebuild'], { 'node-gyp': '^13.2.0' });

  // Preserve the other focused overrides already present on the combined lock stack.
  assert.equal(rootPackage.overrides?.['minimatch@^10.2.5'], '^11.0.1');
  assert.equal(rootPackage.overrides?.['minimatch@^9.0.3'], '^11.0.1');

  const entriesFor = (name) => Object.entries(lock.packages ?? {}).filter(
    ([path]) => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`),
  );

  const tarEntries = entriesFor('tar');
  assert.ok(tarEntries.length > 0, 'tar entries must exist');
  assert.ok(
    tarEntries.every(([, entry]) => /^8\./.test(entry.version)),
    'every resolved tar entry must be in the tar 8 release line',
  );
  assert.ok(
    tarEntries.some(([, entry]) => entry.version === '8.1.9'
      && entry.resolved === 'https://registry.npmjs.org/tar/-/tar-8.1.9.tgz'),
    'the tested tar 8.1.9 package must be present',
  );

  const nodeGypEntries = entriesFor('node-gyp');
  assert.ok(
    nodeGypEntries.some(([, entry]) => entry.version === '13.2.0'
      && entry.resolved === 'https://registry.npmjs.org/node-gyp/-/node-gyp-13.2.0.tgz'),
    'Electron rebuild tooling must resolve node-gyp 13.2.0',
  );

  assert.equal(
    lock.packages?.['node_modules/app-builder-lib']?.dependencies?.tar,
    '^7.5.7',
    'do not rewrite the upstream app-builder-lib range',
  );
  assert.equal(
    lock.packages?.['node_modules/@electron/rebuild']?.dependencies?.['node-gyp'],
    '^12.2.0',
    'do not rewrite the upstream @electron/rebuild range',
  );

  assert.equal(lock.packages?.['node_modules/xlsx']?.version, '0.20.3');
  assert.equal(
    lock.packages?.['node_modules/xlsx']?.resolved,
    'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz',
  );
  assert.equal(lock.packages?.['node_modules/vite']?.version, '6.4.6');
  assert.equal(lock.packages?.['node_modules/cross-spawn']?.version, '7.1.2');
});


test('Electron 45 compatibility workflow preserves the complete audit report as an artifact', () => {
  const workflow = readFileSync(
    new URL('../.github/workflows/ci-electron-builder-tar8-compat.yml', import.meta.url),
    'utf8',
  );
  assert.ok(workflow.includes("name: Upload complete aggregate-lock npm audit JSON"));
  assert.ok(workflow.includes("name: electron-45-aggregate-npm-audit"));
  assert.ok(workflow.includes("path: ${{ runner.temp }}/npm-audit.json"));
  assert.ok(workflow.includes("actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02"));
  assert.ok(workflow.includes("actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803"));
  assert.ok(workflow.includes("actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38"));
  assert.ok(!workflow.includes("actions/checkout@v4"));
  assert.ok(!workflow.includes("actions/setup-node@v4"));
  assert.ok(workflow.includes("import { appendFileSync, readFileSync } from 'node:fs'"));
  assert.ok(workflow.includes("appendFileSync(process.env.GITHUB_STEP_SUMMARY"));
  assert.ok(!workflow.includes("fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY"));
  assert.ok(workflow.includes("const rows = Object.entries(report.vulnerabilities ?? {})"));
});
