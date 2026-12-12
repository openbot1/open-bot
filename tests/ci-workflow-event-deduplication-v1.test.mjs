import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');

test('CI runs the complete matrix for every PR and only main branch pushes', () => {
  assert.match(workflow, /^  push:\s*\n    branches:\s*\["main"\]/m);
  assert.match(workflow, /^  pull_request:\s*\n    branches:\s*\["\*\*"\]/m);
  assert.match(workflow, /shard:\s*\[1,\s*2,\s*3,\s*4,\s*5,\s*6,\s*7,\s*8\]/);
  assert.match(workflow, /os:\s*\[ubuntu-latest,\s*windows-latest,\s*macos-latest\]/);
});

test('PR branches are not also selected by the push trigger', () => {
  const pushBlock = workflow.match(/^  push:\s*\n([\s\S]*?)(?=^  pull_request:)/m)?.[1] ?? '';
  assert.match(pushBlock, /branches:\s*\["main"\]/);
  assert.doesNotMatch(pushBlock, /\["\*\*"\]/);
});
