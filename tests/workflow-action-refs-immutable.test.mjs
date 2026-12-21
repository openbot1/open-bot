import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflowsDirectory = path.join(root, '.github', 'workflows');

function collectWorkflowFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectWorkflowFiles(absolutePath);
    return /\.ya?ml$/i.test(entry.name) ? [absolutePath] : [];
  });
}

const workflows = collectWorkflowFiles(workflowsDirectory).sort();
const expected = new Map([
  ['actions/checkout', 'd23441a48e516b6c34aea4fa41551a30e30af803'],
  ['actions/setup-node', '249970729cb0ef3589644e2896645e5dc5ba9c38'],
  ['actions/setup-python', 'ece7cb06caefa5fff74198d8649806c4678c61a1'],
  // Existing workflows still use the audited v4 pin; packaged UI evidence
  // uses the audited v7 pin. Both must remain full immutable commit SHAs.
  ['actions/upload-artifact', [
    'ea165f8d65b6e75b540449e92b4886f43607fa02',
    'cf430e030ddbb5b0abf93d22962f4752f3646cd9',
  ]],
  ['actions/attest', '1e69f48acb82d1966a394da916b4c1698aa569d6'],
  ['sigstore/cosign-installer', 'ba7bc0a3fef59531c69a25acd34668d6d3fe6f22'],
]);

test('every repository GitHub Actions workflow pins external actions to audited immutable commit SHAs', () => {
  assert.ok(workflows.length > 0, 'the repository has at least one workflow to audit');
  const found = new Map();

  for (const workflowPath of workflows) {
    const workflow = path.relative(root, workflowPath).split(path.sep).join('/');
    const source = readFileSync(workflowPath, 'utf8');
    const uses = [...source.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((match) => match[1]);
    assert.ok(uses.length > 0, workflow + ' contains external actions to audit');

    for (const actionRef of uses) {
      // Local composite actions and reusable workflows are versioned with
      // this repository; every external action must use an audited full SHA.
      if (actionRef.startsWith('./') || actionRef.startsWith('../')) continue;

      const separator = actionRef.lastIndexOf('@');
      assert.ok(separator > 0, workflow + ': action ref must include a SHA: ' + actionRef);
      const action = actionRef.slice(0, separator);
      const sha = actionRef.slice(separator + 1);
      assert.match(sha, /^[a-f0-9]{40}$/i, workflow + ': ' + action + ' must use a full immutable commit SHA');
      const approvedPins = expected.get(action);
      assert.ok(
        (Array.isArray(approvedPins) ? approvedPins : [approvedPins]).includes(sha),
        workflow + ': unexpected or unaudited pin for ' + action,
      );
      found.set(action, (found.get(action) ?? 0) + 1);
    }
  }

  for (const action of expected.keys()) {
    assert.ok((found.get(action) ?? 0) > 0, 'expected action ' + action + ' to remain in the audited workflow set');
  }
});
