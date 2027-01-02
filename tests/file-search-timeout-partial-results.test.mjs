import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { searchFilesDeep } from '../packages/tools/src/fileSearchTools.ts';

function write(root, relative, content) {
  const full = path.join(root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

test('file search timeout starts after discovery and preserves first-file partial matches', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-search-timeout-'));
  write(dir, 'many/big.txt', 'foo\\n'.repeat(200_000));
  const result = searchFilesDeep({ workspaceDir: dir, pattern: 'foo', path: 'many', maxResults: 500, maxFiles: 1000, timeoutMs: 1 });
  assert.equal(result.timedOut, true);
  assert.ok(result.matches.length > 0, 'at least the scanned prefix survives the timeout');
  assert.ok(result.matches.length < 200_000, 'the scan stops at the deadline');
});

test('file search timeout is checked even when a large file has no matches', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-search-timeout-'));
  write(dir, 'many/no-hits.txt', 'bar\\n'.repeat(200_000));
  const result = searchFilesDeep({ workspaceDir: dir, pattern: 'foo', path: 'many', maxResults: 500, maxFiles: 1000, timeoutMs: 1 });
  assert.equal(result.timedOut, true);
  assert.equal(result.matches.length, 0);
  assert.ok(result.filesSearched <= 1);
});
