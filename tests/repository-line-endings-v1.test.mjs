import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT_FILES = [
  '.gitattributes',
  'package.json',
  'scripts/sync-version.mjs',
  'packages/core/src/appVersion.ts',
  'apps/desktop/src/appVersion.ts',
  'tests/release-version-sync-cli-v1.test.mjs',
];

test('repository text files have LF checkout attributes', () => {
  const result = spawnSync('git', ['check-attr', 'text', 'eol', '--', ...TEXT_FILES], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);

  const expected = TEXT_FILES.flatMap((file) => [
    file + ': text: auto',
    file + ': eol: lf',
  ])]).join('\n');
  assert.equal(result.stdout.trim(), expected);
});
