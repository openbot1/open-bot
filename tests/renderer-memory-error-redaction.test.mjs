import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const helperBuild = await build({
  entryPoints: [fileURLToPath(new URL('../apps/desktop/src/renderer/components/memoryErrorRedaction.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  write: false,
});
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperBuild.outputFiles[0].contents).toString('base64')}`;
const {
  REDACTED_DISPLAY_VALUE,
  redactDisplayValue,
  redactMemoryErrorMessage,
} = await import(helperUrl);

const files = [
  ['MemoryView.tsx', 4],
  ['MemoryLettaView.tsx', 9],
  ['MemoryBlocksView.tsx', 10],
  ['MemoryNotesView.tsx', 15],
  ['VerbatimMemoryView.tsx', 8],
  ['GraphView.tsx', 8],
  ['MemoryV2View.tsx', 4],
  ['MemoryBlocksEditor.tsx', 6],
  ['MemoryV3View.tsx', 5],
  ['MemoryV5View.tsx', 3],
  ['MemoryTimelineView.tsx', 2],
].map(([name, count]) => ({
  name,
  count,
  source: readFileSync(new URL('../apps/desktop/src/renderer/components/' + name, import.meta.url), 'utf8'),
}));

test('every live Memory workspace exception display uses canonical display-only redaction', () => {
  let total = 0;
  for (const file of files) {
    assert.ok(file.source.includes("import { redactMemoryErrorMessage } from './memoryErrorRedaction';"), file.name + ' imports the helper');
    assert.equal(
      (file.source.match(/setError\(redactMemoryErrorMessage\(e, t\('/g) ?? []).length,
      file.count,
      file.name + ' guards every expected exception display path',
    );
    assert.equal(
      file.source.split('redactMemoryErrorMessage(').length - 1,
      file.count,
      file.name + ' uses the helper only for error-state writes',
    );
    assert.doesNotMatch(file.source, /setError\(e instanceof Error\s*\?\s*e\.message/, file.name + ' must not expose raw Error.message');
    assert.match(
      file.source,
      /className="error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/,
      file.name + ' errors are announced as atomic assertive alerts',
    );
    total += file.count;
  }
  assert.equal(total, 74, 'all 74 previously unredacted Memory error paths are covered');
});

test('credential-bearing memory errors are masked while ordinary diagnostics stay readable', () => {
  const fixtures = [
    'Memory storage failed: api_key=INLINE_MEMORY_KEY',
    'Graph lookup failed: Bearer INLINE_GRAPH_TOKEN',
    'Notes export failed at https://user:INLINE_MEMORY_PASSWORD@example.test/export',
    'Memory block service failed: authorization: Basic INLINE_BASIC_MEMORY_SECRET',
    'Timeline provider failed: session_id=INLINE_MEMORY_SESSION',
    'Verbatim search failed: ghp_0123456789abcdefghijkl',
  ];
  for (const fixture of fixtures) {
    assert.equal(redactMemoryErrorMessage(new Error(fixture), 'Memory operation failed.'), REDACTED_DISPLAY_VALUE, fixture);
  }

  for (const message of [
    'Workspace is unavailable.',
    'No memory entries were found.',
    'auth: required',
    'Basic authentication failed',
  ]) {
    assert.equal(redactMemoryErrorMessage(new Error(message), 'Memory operation failed.'), message);
  }
});

test('unknown and empty exceptions keep the component-localized fallback', () => {
  const fallback = 'Could not load this memory view.';
  assert.equal(redactMemoryErrorMessage({ message: 'api_key=INLINE_UNKNOWN_KEY' }, fallback), fallback);
  assert.equal(redactMemoryErrorMessage('Bearer INLINE_THROWN_STRING', fallback), fallback);
  assert.equal(redactMemoryErrorMessage(null, fallback), fallback);
  assert.equal(redactMemoryErrorMessage(new Error(''), fallback), fallback);
});

test('redaction remains non-mutating and display-only', () => {
  const source = { note: 'Local content', api_key: 'INLINE_SOURCE_MEMORY_KEY' };
  const display = redactDisplayValue(source);
  assert.deepEqual(display, { note: 'Local content', api_key: REDACTED_DISPLAY_VALUE });
  assert.equal(source.api_key, 'INLINE_SOURCE_MEMORY_KEY');
});
