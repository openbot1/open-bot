import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const testFile = resolve(repositoryRoot, 'tests/connectors-v07.test.mjs');
const testSource = await readFile(testFile, 'utf8');
const testNames = [...testSource.matchAll(/^test\\('([^']+)'/gm)].map((match) => match[1]);

const EXPECTED_TEST_COUNT = 16;
const PER_TEST_TIMEOUT_MS = 120_000;

if (testNames.length !== EXPECTED_TEST_COUNT) {
  throw new Error(
    'Expected ' + EXPECTED_TEST_COUNT + ' top-level connectors-v07 tests; found ' +
      testNames.length + '. Update this isolated runner deliberately before continuing.',
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
}

function timestamp() {
  return new Date().toISOString();
}

function killProcessTree(child) {
  if (!child.pid) {
    child.kill('SIGKILL');
    return;
  }

  if (process.platform === 'win32') {
    const result = spawnSync(
      'taskkill',
      ['/PID', String(child.pid), '/T', '/F'],
      { stdio: 'ignore', timeout: 5_000 },
    );
    if (result.error) child.kill('SIGKILL');
    return;
  }

  try {
    // The child is detached, so its PID is also the process-group ID.
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

function runOneTest(name, index) {
  return new Promise((resolveResult) => {
    const startedAt = Date.now();
    const pattern = '^' + escapeRegExp(name) + '$';
    const args = [
      '--test',
      '--test-force-exit',
      '--test-timeout=' + PER_TEST_TIMEOUT_MS,
      '--test-name-pattern',
      pattern,
      testFile,
    ];
    let timedOut = false;
    let spawnError = null;

    console.log(
      'CONNECTORS_V07_TEST_START_UTC=' + timestamp() +
      ' index=' + (index + 1) + '/' + testNames.length +
      ' name=' + JSON.stringify(name),
    );

    const child = spawn(process.execPath, args, {
      cwd: repositoryRoot,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
      windowsHide: true,
    });

    const watchdog = setTimeout(() => {
      timedOut = true;
      console.error(
        'CONNECTORS_V07_TEST_WATCHDOG_KILL_UTC=' + timestamp() +
        ' timeout_ms=' + PER_TEST_TIMEOUT_MS +
        ' pid=' + child.pid +
        ' name=' + JSON.stringify(name),
      );
      killProcessTree(child);
    }, PER_TEST_TIMEOUT_MS);

    child.once('error', (error) => {
      spawnError = error;
    });

    child.once('close', (code, signal) => {
      clearTimeout(watchdog);
      const elapsedMs = Date.now() - startedAt;
      const passed = !timedOut && !spawnError && code === 0;
      console.log(
        'CONNECTORS_V07_TEST_END_UTC=' + timestamp() +
        ' index=' + (index + 1) + '/' + testNames.length +
        ' elapsed_ms=' + elapsedMs +
        ' exit_code=' + (code ?? 'null') +
        ' signal=' + (signal ?? 'none') +
        ' timed_out=' + timedOut +
        ' passed=' + passed +
        ' name=' + JSON.stringify(name),
      );
      if (spawnError) {
        console.error('CONNECTORS_V07_TEST_SPAWN_ERROR=' + spawnError.message);
      }
      resolveResult({ name, passed, timedOut, code, signal, spawnError });
    });
  });
}

let passed = 0;
let failed = 0;
let timedOut = 0;

for (let index = 0; index < testNames.length; index += 1) {
  const result = await runOneTest(testNames[index], index);
  if (result.passed) passed += 1;
  else failed += 1;
  if (result.timedOut) timedOut += 1;
}

console.log(
  'CONNECTORS_V07_ISOLATED_SUMMARY_UTC=' + timestamp() +
  ' total=' + testNames.length +
  ' passed=' + passed +
  ' failed=' + failed +
  ' timed_out=' + timedOut,
);

if (failed > 0) process.exitCode = 1;
