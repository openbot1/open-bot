import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const rootPackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const globPackagePath = require.resolve('glob/package.json');
const globPackage = JSON.parse(readFileSync(globPackagePath, 'utf8'));
const globCommon = readFileSync(join(globPackagePath, '..', 'common.js'), 'utf8');
const glob = require('glob');

test('locked Electron Builder glob remains CJS glob 7 and postinstall applies the reviewed backport', () => {
  assert.equal(lock.packages?.['node_modules/glob']?.version, '7.2.3');
  assert.equal(lock.packages?.['node_modules/glob']?.dev, true);
  assert.equal(globPackage.version, '7.2.3');
  assert.equal(typeof glob, 'function');
  assert.equal(typeof glob.sync, 'function');
  assert.equal(rootPackage.scripts?.postinstall, 'node scripts/patch-glob-absolute-ignore.mjs');
  assert.ok(globCommon.includes('function ignoreMap (self, pattern) {'), 'postinstall must install a module-scope ignoreMap declaration');
  assert.ok(globCommon.includes('absoluteIgnoreMatcher'));
  assert.ok(globCommon.includes('absoluteGlobstarMatcher'));
  assert.ok(globCommon.includes('absoluteIgnoreRoot'));
  assert.ok(globCommon.includes('path.relative(item.absoluteIgnoreRoot, absoluteCandidate)'), 'absolute ignores must match candidates relative to a literal filesystem root');
});

test('absolute ignores are anchored to a brace/bracket root instead of being brace-expanded away', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'open-bot-glob-{7,8}[literal]+@(x)-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  writeFileSync(join(root, 'keep.txt'), 'keep');
  writeFileSync(join(root, 'skip.log'), 'secret');
  mkdirSync(join(root, 'ignored-dir'));
  writeFileSync(join(root, 'ignored-dir', 'nested.txt'), 'secret');

  const absoluteFileIgnore = glob.sync('*', {
    cwd: root,
    root,
    ignore: ['/skip.log'],
  });
  assert.deepEqual(absoluteFileIgnore.sort(), ['ignored-dir', 'keep.txt']);

  const absoluteGlobstarIgnore = glob.sync('**/*', {
    cwd: root,
    root,
    ignore: ['/ignored-dir/**'],
  });
  assert.ok(!absoluteGlobstarIgnore.some((entry) => entry === 'ignored-dir' || entry.startsWith('ignored-dir/')));

  // Fully qualified paths are accepted too; on Windows this exercises the
  // drive-root branch rather than only the root-relative /skip.log form.
  const fullyQualifiedFileIgnore = glob.sync('*', {
    cwd: root,
    root,
    ignore: [join(root, 'skip.log')],
  });
  assert.deepEqual(fullyQualifiedFileIgnore.sort(), ['ignored-dir', 'keep.txt']);

  const fullyQualifiedGlobstarIgnore = glob.sync('**/*', {
    cwd: root,
    root,
    ignore: [join(root, 'ignored-dir', '**')],
  });
  assert.ok(!fullyQualifiedGlobstarIgnore.some((entry) => entry === 'ignored-dir' || entry.startsWith('ignored-dir/')));

  mkdirSync(join(root, 'secret'));
  writeFileSync(join(root, 'secret', 'skip.log'), 'secret');
  writeFileSync(join(root, 'secret', 'keep.txt'), 'keep');
  const absoluteWildcardIgnore = glob.sync('**/*', {
    cwd: root,
    root,
    ignore: ['/secret/*.log'],
  });
  assert.ok(!absoluteWildcardIgnore.includes('secret/skip.log'));
  assert.ok(absoluteWildcardIgnore.includes('secret/keep.txt'));

  const absoluteSearchPattern = glob.sync('/*.log', {
    cwd: root,
    root,
    ignore: ['/skip.log'],
  });
  assert.deepEqual(absoluteSearchPattern, [], 'absolute search results must not be double-rooted before absolute ignore matching');
});

test('relative ignore and ordinary roots retain their legacy matching behavior', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'open-bot-glob-plain-root-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  writeFileSync(join(root, 'keep.txt'), 'keep');
  writeFileSync(join(root, 'skip.log'), 'secret');
  const relativeIgnore = glob.sync('*', {
    cwd: root,
    root,
    ignore: ['skip.log'],
  });
  assert.deepEqual(relativeIgnore, ['keep.txt']);
});
