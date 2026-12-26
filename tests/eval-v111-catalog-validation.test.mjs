import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/evalV111CatalogValidation.ts'),
  'utf8',
);
const compiled = ts.transpileModule(SOURCE, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
const { validateTaskCatalog, validateProfileCatalog } = await import(moduleUrl);

function task(overrides = {}) {
  return {
    id: 'task-one',
    name: 'Sample task',
    kind: 'coding',
    description: 'A bounded task description.',
    timeoutMs: 1_000,
    tests: [{ name: 'file-exists', weight: 1 }],
    ...overrides,
  };
}

function profile(overrides = {}) {
  return {
    id: 'profile-one',
    label: 'Coding',
    kind: 'coding',
    description: 'Writes code and verifies it with tests.',
    provider: 'ollama',
    model: '',
    tools: ['read_file'],
    turnBudget: 1,
    enabled: true,
    ...overrides,
  };
}

test('task catalog accepts valid records and an intentionally empty catalog', () => {
  assert.equal(validateTaskCatalog([task()]), true);
  assert.equal(validateTaskCatalog([]), true);
});

test('task catalog rejects invalid roots, non-record entries and oversized catalogs', () => {
  for (const value of [null, undefined, {}, 'tasks', 42]) {
    assert.equal(validateTaskCatalog(value), false);
  }
  assert.equal(validateTaskCatalog(new Array(101).fill(task())), false);
  assert.equal(validateTaskCatalog([null]), false);
  assert.equal(validateTaskCatalog([[]]), false);
});

test('task catalog enforces required bounded text fields and unique IDs', () => {
  const invalidRecords = [
    task({ id: '' }),
    task({ id: '  ' }),
    task({ id: 'x'.repeat(129) }),
    task({ id: 1 }),
    task({ name: '' }),
    task({ name: 'x'.repeat(161) }),
    task({ kind: 'x'.repeat(65) }),
    task({ description: 'x'.repeat(2_001) }),
  ];
  for (const value of invalidRecords) assert.equal(validateTaskCatalog([value]), false);
  assert.equal(validateTaskCatalog([task(), task({ name: 'A second task' })]), false);
});

test('task catalog enforces timeout, nested test shape, bounded weights and unique test names', () => {
  for (const timeoutMs of [999, 3_600_001, 1_000.5, Number.MAX_SAFE_INTEGER + 1, '1000']) {
    assert.equal(validateTaskCatalog([task({ timeoutMs })]), false);
  }
  for (const tests of [null, 'checks', new Array(101).fill({ name: 'x', weight: 1 })]) {
    assert.equal(validateTaskCatalog([task({ tests })]), false);
  }
  for (const check of [null, [], { name: '', weight: 1 }, { name: 'x'.repeat(129), weight: 1 }, { name: 'ok', weight: 0 }, { name: 'ok', weight: 10_001 }, { name: 'ok', weight: 1.5 }]) {
    assert.equal(validateTaskCatalog([task({ tests: [check] })]), false);
  }
  assert.equal(validateTaskCatalog([task({ tests: [{ name: 'same', weight: 1 }, { name: 'same', weight: 2 }] })]), false);
});

test('profile catalog accepts valid records and an intentionally empty catalog', () => {
  assert.equal(validateProfileCatalog([profile()]), true);
  assert.equal(validateProfileCatalog([]), true);
  assert.equal(validateProfileCatalog([profile({ model: 'local-model-v1' })]), true);
});

test('profile catalog rejects invalid roots, non-record entries and oversized catalogs', () => {
  for (const value of [null, undefined, {}, 'profiles', 42]) {
    assert.equal(validateProfileCatalog(value), false);
  }
  assert.equal(validateProfileCatalog(new Array(101).fill(profile())), false);
  assert.equal(validateProfileCatalog([null]), false);
  assert.equal(validateProfileCatalog([[]]), false);
});

test('profile catalog enforces bounded fields, unique IDs, booleans and safe integer budgets', () => {
  const invalidRecords = [
    profile({ id: '' }),
    profile({ id: 'x'.repeat(129) }),
    profile({ label: '' }),
    profile({ label: 'x'.repeat(161) }),
    profile({ kind: 'x'.repeat(65) }),
    profile({ description: 'x'.repeat(2_001) }),
    profile({ provider: 'x'.repeat(129) }),
    profile({ model: 'x'.repeat(257) }),
    profile({ turnBudget: 0 }),
    profile({ turnBudget: 10_001 }),
    profile({ turnBudget: 1.25 }),
    profile({ turnBudget: Number.MAX_SAFE_INTEGER + 1 }),
    profile({ enabled: 'true' }),
  ];
  for (const value of invalidRecords) assert.equal(validateProfileCatalog([value]), false);
  assert.equal(validateProfileCatalog([profile(), profile({ label: 'Another profile' })]), false);
});

test('profile catalog validates tool arrays, bounded tool names and duplicate tools', () => {
  for (const tools of [null, 'read_file', new Array(101).fill('tool')]) {
    assert.equal(validateProfileCatalog([profile({ tools })]), false);
  }
  for (const tools of [[''], ['x'.repeat(129)], ['read_file', 'read_file'], [null]]) {
    assert.equal(validateProfileCatalog([profile({ tools })]), false);
  }
});
