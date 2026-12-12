import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

import { WorkspaceManager } from '../packages/core/dist/index.js';

const HOST_BUDGET = {
  cpuCores: 8,
  ramBytes: 8 * 1024 ** 3,
  diskBytes: 20 * 1024 ** 3,
};

test('workspace file listing returns a deterministic natural-order subset at the 200-entry cap', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-workspace-list-order-'));
  try {
    const manager = new WorkspaceManager({
      rootDir: path.join(root, 'workspaces'),
      hostBudget: HOST_BUDGET,
    });
    const workspace = manager.create({ id: 'list-order-test', backend: 'local' });
    const names = [
      ...Array.from({ length: 202 }, (_, index) => `file-${index + 1}.txt`),
      'File-1.txt',
      'FILE-1.txt',
      'fîle-1.txt',
    ];

    // Deliberately create in reverse order so the result cannot rely on the
    // insertion order observed on a particular filesystem.
    for (const name of [...names].reverse()) {
      fs.writeFileSync(path.join(workspace.filesDir, name), name, 'utf8');
    }

    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const expected = [...names]
      .sort((left, right) => collator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0))
      .slice(0, 200);
    const actual = workspace.listFiles().map((entry) => entry.relPath);

    assert.equal(actual.length, 200);
    assert.deepEqual(actual, expected);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
