import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(REPO, 'apps/desktop/src/main/evalV111CatalogSummary.ts'),
  'utf8',
);
const compiled = ts.transpileModule(SOURCE, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
const { summarizeEvalV111ProfileCatalog } = await import(moduleUrl);

function profile(overrides = {}) {
  return {
    id: 'profile-one',
    label: 'Coding',
    kind: 'coding',
    description: 'A bounded description.',
    provider: 'ollama',
    model: '',
    tools: ['read_file'],
    turnBudget: 30,
    enabled: true,
    systemPrompt: 'MUST NOT cross IPC',
    denyTools: ['git_commit'],
    maxTokensPerTurn: 4096,
    builtin: true,
    ...overrides,
  };
}

test('profile summaries keep only the read-only renderer contract and omit private fields', () => {
  const result = summarizeEvalV111ProfileCatalog([profile()]);
  assert.deepEqual(result, [{
    id: 'profile-one',
    label: 'Coding',
    kind: 'coding',
    description: 'A bounded description.',
    provider: 'ollama',
    model: '',
    tools: ['read_file'],
    turnBudget: 30,
    enabled: true,
  }]);
  assert.equal(JSON.stringify(result).includes('MUST NOT cross IPC'), false);
  assert.equal(JSON.stringify(result).includes('denyTools'), false);
  assert.equal(JSON.stringify(result).includes('maxTokensPerTurn'), false);
  assert.equal(JSON.stringify(result).includes('builtin'), false);
});

test('an intentionally empty profile catalog is accepted', () => {
  assert.deepEqual(summarizeEvalV111ProfileCatalog([]), []);
});

test('over-count and malformed catalogs fail closed instead of silently truncating', () => {
  assert.throws(() => summarizeEvalV111ProfileCatalog(new Array(101).fill(profile())), /count exceeds/);
  assert.throws(() => summarizeEvalV111ProfileCatalog(null), /must be an array/);
  assert.throws(() => summarizeEvalV111ProfileCatalog([null]), /invalid or oversized profile/);
});

test('all profile text fields are bounded to the renderer contract', () => {
  for (const value of [
    profile({ id: 'x'.repeat(129) }),
    profile({ label: 'x'.repeat(161) }),
    profile({ kind: 'x'.repeat(65) }),
    profile({ description: 'x'.repeat(2_001) }),
    profile({ provider: 'x'.repeat(129) }),
    profile({ model: 'x'.repeat(257) }),
    profile({ tools: new Array(101).fill('read_file') }),
    profile({ turnBudget: 0 }),
    profile({ enabled: 'true' }),
  ]) {
    assert.throws(() => summarizeEvalV111ProfileCatalog([value]), /invalid or oversized profile/);
  }
});

test('duplicate profile IDs, duplicate tools and oversized tool names fail closed', () => {
  assert.throws(
    () => summarizeEvalV111ProfileCatalog([profile({ tools: ['x'.repeat(129)] })]),
    /invalid, oversized or duplicate tool name/,
  );
  assert.throws(
    () => summarizeEvalV111ProfileCatalog([profile(), profile({ label: 'Another' })]),
    /duplicate profile ID/,
  );
  assert.throws(
    () => summarizeEvalV111ProfileCatalog([profile({ tools: ['read_file', 'read_file'] })]),
    /invalid, oversized or duplicate tool name/,
  );
});
