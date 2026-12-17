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
  assert.deepEqual(rootPackage.overrides?.['app-builder-lib'], { tar: '^8.1.9' });
  assert.deepEqual(rootPackage.overrides?.['@electron/rebuild'], { 'node-gyp': '^13.2.0' });

  // Preserve the other focused overrides already present on the combined lock stack.
  assert.equal(rootPackage.overrides?.['minimatch@^10.2.5'], '^11.0.1');
  assert.equal(rootPackage.overrides?.['minimatch@^9.0.3'], '^11.0.1');

  const entriesFor = (name) => Object.entries(lock.packages ?? {}).filter(
    ([path]) => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`),
  );

  assert.deepEqual(
    entriesFor('tar').map(([path, entry]) => ({ path, version: entry.version, resolved: entry.resolved })),
    [{
      path: 'node_modules/tar',
      version: '8.1.9',
      resolved: 'https://registry.npmjs.org/tar/-/tar-8.1.9.tgz',
    }],
    'every tar dependency must resolve to the tested tar 8.1.9 package',
  );

  assert.deepEqual(
    entriesFor('node-gyp').map(([path, entry]) => ({ path, version: entry.version, resolved: entry.resolved })),
    [{
      path: 'node_modules/node-gyp',
      version: '13.2.0',
      resolved: 'https://registry.npmjs.org/node-gyp/-/node-gyp-13.2.0.tgz',
    }],
    'Electron rebuild tooling must resolve the tested node-gyp 13.2.0 package',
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
