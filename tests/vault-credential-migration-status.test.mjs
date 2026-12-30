import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(path.join(REPO, 'apps/desktop/src/main/vaultCredentialMigrationStatus.ts'), 'utf8');
const compiled = ts.transpileModule(SOURCE, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
const { readCredentialMigrationStatusSnapshot } = await import(moduleUrl);

function snapshot(status, count) {
  let reads = 0;
  const result = readCredentialMigrationStatusSnapshot(status, () => { reads += 1; return count; });
  assert.equal(reads, 1, 'pending migration count must be read once');
  return result;
}

test('attention remains while durable credentials are pending', () => {
  assert.deepEqual(snapshot('attention', 3), {status: 'attention', pendingCount: 3});
});
test('ordinary pending credentials are deferred', () => {
  assert.deepEqual(snapshot('complete', 2), {status: 'deferred', pendingCount: 2});
  assert.deepEqual(snapshot('deferred', 1), {status: 'deferred', pendingCount: 1});
});
test('empty migration queue clears stale attention', () => {
  assert.deepEqual(snapshot('attention', 0), {status: 'complete', pendingCount: 0});
  assert.deepEqual(snapshot('deferred', 0), {status: 'complete', pendingCount: 0});
});
test('invalid pending counts fail closed', () => {
  for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity]) {
    assert.throws(() => readCredentialMigrationStatusSnapshot('complete', () => value), /non-negative safe integer/);
  }
});
