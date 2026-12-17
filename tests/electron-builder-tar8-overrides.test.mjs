import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rootPackage = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const lock = JSON.parse(
  readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'),
);

test('Electron Builder tar 8 and Electron rebuild node-gyp 13 overrides are narrowly scoped', () => {
  assert.deepEqual(rootPackage.overrides, {
    'app-builder-lib': { tar: '^8.1.9' },
    '@electron/rebuild': { 'node-gyp': '^13.2.0' },
  });

  const tarEntries = Object.entries(lock.packages ?? {}).filter(
    ([path]) => path === 'node_modules/tar' || path.endsWith('/node_modules/tar'),
  );
  const nodeGypEntries = Object.entries(lock.packages ?? {}).filter(
    ([path]) => path === 'node_modules/node-gyp' || path.endsWith('/node_modules/node-gyp'),
  );

  assert.deepEqual(
    tarEntries.map(([path, entry]) => ({ path, version: entry.version, resolved: entry.resolved })),
    [{
      path: 'node_modules/tar',
      version: '8.1.9',
      resolved: 'https://registry.npmjs.org/tar/-/tar-8.1.9.tgz',
    }],
    'every tar dependency must resolve to the tested safe 8.1.9 package',
  );
  assert.deepEqual(
    nodeGypEntries.map(([path, entry]) => ({ path, version: entry.version, resolved: entry.resolved })),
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
    'keep upstream app-builder-lib range unchanged',
  );
  assert.equal(
    lock.packages?.['node_modules/@electron/rebuild']?.dependencies?.['node-gyp'],
    '^12.2.0',
    'keep upstream @electron/rebuild range unchanged',
  );
});
