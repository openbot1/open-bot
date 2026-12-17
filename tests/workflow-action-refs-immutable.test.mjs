import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflows = [
  '.github/workflows/ci.yml',
  '.github/workflows/native-draft-release.yml',
  '.github/workflows/sign-linux-appimage.yml',
];
const expected = new Map([
  ['actions/checkout', '11d5960a326750d5838078e36cf38b85af677262'],
  ['actions/setup-node', '49933ea5288caeca8642d1e84afbd3f7d6820020'],
  ['actions/setup-python', 'a26af69be951a213d495a4c3e4e4022e16d87065'],
  ['sigstore/cosign-installer', 'ba7bc0a3fef59531c69a25acd34668d6d3fe6f22'],
]);

test('production GitHub Actions workflows pin every external action to an immutable commit SHA', () => {
  const found = new Map();
  for (const workflow of workflows) {
    const source = readFileSync(path.join(root, workflow), 'utf8');
    const uses = [...source.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((match) => match[1]);
    assert.ok(uses.length > 0, `${workflow} contains external actions to audit`);
    for (const actionRef of uses) {
      const separator = actionRef.lastIndexOf('@');
      assert.ok(separator > 0, `${workflow}: action ref must include a SHA: ${actionRef}`);
      const action = actionRef.slice(0, separator);
      const sha = actionRef.slice(separator + 1);
      assert.match(sha, /^[a-f0-9]{40}$/i, `${workflow}: ${action} must use a full immutable commit SHA`);
      assert.equal(expected.get(action), sha, `${workflow}: unexpected pin for ${action}`);
      found.set(action, (found.get(action) ?? 0) + 1);
    }
  }

  for (const action of expected.keys()) {
    assert.ok((found.get(action) ?? 0) > 0, `expected action ${action} to remain in the audited workflow set`);
  }
});
