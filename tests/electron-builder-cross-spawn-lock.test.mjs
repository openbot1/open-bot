import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const lock = JSON.parse(
  readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'),
);

test('Electron builder transitive cross-spawn is pinned to the Windows-security fixed 7.1.2 tarball', () => {
  const entries = Object.entries(lock.packages ?? {}).filter(
    ([path]) => path === 'node_modules/cross-spawn' || path.endsWith('/node_modules/cross-spawn'),
  );

  assert.equal(entries.length, 1, 'expected a single deduplicated cross-spawn package');
  assert.deepEqual(
    {
      version: entries[0][1].version,
      resolved: entries[0][1].resolved,
      integrity: entries[0][1].integrity,
    },
    {
      version: '7.1.2',
      resolved: 'https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.1.2.tgz',
      integrity: 'sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==',
    },
    'the lock entry must match the maintainer-published 7.1.2 tarball',
  );

  assert.equal(
    lock.packages?.['node_modules/builder-util']?.dependencies?.['cross-spawn'],
    '^7.0.6',
    'electron-builder dependency range must remain unchanged',
  );
  assert.equal(
    lock.packages?.['node_modules/@malept/cross-spawn-promise']?.dependencies?.['cross-spawn'],
    '^7.0.1',
    'electron rebuild helper dependency range must remain unchanged',
  );
});
