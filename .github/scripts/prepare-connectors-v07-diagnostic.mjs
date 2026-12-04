import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const sourcePath = resolve('tests/connectors-v07.test.mjs');
const generatedPath = resolve('tests/connectors-v07.diagnostic.generated.test.mjs');
const source = await readFile(sourcePath, 'utf8');
const importLine = "import { test, afterEach } from 'node:test';";
const occurrences = source.split(importLine).length - 1;

if (occurrences !== 1) {
  throw new Error(
    `Expected exactly one node:test import in ${sourcePath}; found ${occurrences}. Refusing to generate an incomplete diagnostic copy.`,
  );
}

const instrumentedImport = `import { test as nodeTest, afterEach } from 'node:test';

const DIAGNOSTIC_TEST_TIMEOUT_MS = 120_000;

// All declarations in this file use the top-level test(name, fn) form.
// Wrapping the callback records UTC START/END markers without changing the
// original test source. The first START without END identifies the test that
// was active when its per-test timeout was reported.
function test(name, fn) {
  if (typeof fn !== 'function') {
    throw new TypeError(`Unsupported diagnostic test declaration: ${String(name)}`);
  }

  return nodeTest(name, { timeout: DIAGNOSTIC_TEST_TIMEOUT_MS }, async (t) => {
    const started = process.hrtime.bigint();
    const timestamp = () => new Date().toISOString();
    console.log(`DIAG_TEST_START_UTC=${timestamp()} name=${JSON.stringify(name)}`);
    try {
      return await fn(t);
    } finally {
      const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
      console.log(
        `DIAG_TEST_END_UTC=${timestamp()} elapsed_ms=${elapsedMs.toFixed(1)} name=${JSON.stringify(name)}`,
      );
    }
  });
}`;

const generated = source.replace(importLine, instrumentedImport);
await writeFile(generatedPath, generated, { encoding: 'utf8', flag: 'wx' });
const topLevelTests = (source.match(/^test\(/gm) ?? []).length;
console.log(
  `Prepared ${generatedPath}; instrumented ${topLevelTests} top-level tests; timeout=120000ms each.`,
);
