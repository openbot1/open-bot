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
  ['actions/checkout', 'd23441a48e516b6c34aea4fa41551a30e30af803'],
  ['actions/setup-node', '249970729cb0ef3589644e2896645e5dc5ba9c38'],
  ['actions/setup-python', 'ece7cb06caefa5fff74198d8649806c4678c61a1'],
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
