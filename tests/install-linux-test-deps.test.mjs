import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const SCRIPT = new URL('../.github/scripts/install-linux-test-deps.sh', import.meta.url);
const SUPPORTED = process.platform === 'linux' && existsSync('/usr/bin/timeout');

const SUDO = String.raw\`#!/usr/bin/env bash
set -euo pipefail
if [[ "$#" -ge 3 && "$1" == "mv" && "$3" == "$SOURCE_TO_BREAK" ]]; then
  echo "mocked apt source restoration failure" >&2
  exit 77
fi
exec "$@"
\`;
const APT_GET = String.raw\`#!/usr/bin/env bash
set -euo pipefail
count=0
if [[ -f "$APT_CALL_COUNT_FILE" ]]; then read -r count < "$APT_CALL_COUNT_FILE"; fi
count=$((count + 1))
printf '%s' "$count" > "$APT_CALL_COUNT_FILE"
printf '%s\\n' "$*" >> "$APT_CALL_LOG_FILE"
if [[ "$APT_FAIL_MODE" == "always" ]]; then exit 42; fi
if [[ "$APT_FAIL_MODE" == "first" && "$count" -eq 1 ]]; then exit 42; fi
exit 0
\`;
const NOOP = '#!/usr/bin/env bash\\nexit 0\\n';

function createHarness(failureMode = 'none') {
  const root = mkdtempSync(join(tmpdir(), 'openbot-apt-restore-test-'));
  const bin = join(root, 'bin');
  const sourceDir = join(root, 'sources.list.d');
  mkdirSync(bin, { recursive: true });
  mkdirSync(sourceDir, { recursive: true });

  const sources = [
    ['microsoft-azure.list', 'deb https://packages.microsoft.com/ubuntu/24.04/prod noble main\\n'],
    ['microsoft-prod.list', 'deb [arch=amd64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\\n'],
    ['ubuntu-extra.list', 'deb http://archive.ubuntu.com/ubuntu noble main\\n'],
  ];
  for (const [name, contents] of sources) {
    writeFileSync(join(sourceDir, name), contents);
  }

  const writeExecutable = (name, contents) => {
    const file = join(bin, name);
    writeFileSync(file, contents);
    execFileSync('/bin/chmod', ['755', file]);
  };
  writeExecutable('sudo', SUDO);
  writeExecutable('apt-get', APT_GET);
  writeExecutable('sleep', NOOP);
  for (const command of ['xdotool', 'import', 'ffmpeg', 'soffice', 'bwrap']) {
    writeExecutable(command, NOOP);
  }

  const env = {
    ...process.env,
    PATH: bin + ':/usr/bin:/bin',
    OPENBOT_APT_SOURCE_LIST_DIR: sourceDir,
    APT_CALL_COUNT_FILE: join(root, 'apt-count'),
    APT_CALL_LOG_FILE: join(root, 'apt-calls.log'),
    APT_FAIL_MODE: failureMode,
    SOURCE_TO_BREAK: '',
  };

  return { root, sourceDir, sources, env };
}

function runInstall(env) {
  try {
    const stdout = execFileSync('/bin/bash', [SCRIPT.pathname], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: error.status ?? null,
      stdout: String(error.stdout ?? ''),
      stderr: String(error.stderr ?? ''),
      signal: error.signal ?? null,
    };
  }
}

function aptCalls(env) {
  const file = env.APT_CALL_LOG_FILE;
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\\n').filter(Boolean) : [];
}

function cleanup(root) {
  rmSync(root, { recursive: true, force: true });
}

test('Linux apt installer retries a transient failure and restores only Microsoft sources', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('first');
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      aptCalls(harness.env),
      [
        '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 update',
        '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 update',
        '-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 install --yes --no-install-recommends bubblewrap xdotool imagemagick ffmpeg libreoffice-writer',
      ],
    );
    for (const [name, contents] of harness.sources) {
      assert.equal(readFileSync(join(harness.sourceDir, name), 'utf8'), contents);
    }
    assert.equal(result.stderr.includes('failed after'), false);
  } finally {
    cleanup(harness.root);
  }
});

test('Linux apt installer preserves the final apt exit status and restores sources after both attempts fail', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('always');
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 42, result.stderr);
    assert.equal(aptCalls(harness.env).length, 2, 'update must be attempted exactly twice');
    assert.match(result.stderr, /failed after 2 bounded attempt\\(s\\) \\(exit 42\\)/);
    for (const [name, contents] of harness.sources) {
      assert.equal(readFileSync(join(harness.sourceDir, name), 'utf8'), contents);
    }
    assert.doesNotMatch(result.stderr, /backup retained/);
  } finally {
    cleanup(harness.root);
  }
});

test('Linux apt installer fails closed and retains the backup when source restoration fails', {
  skip: !SUPPORTED,
}, () => {
  const harness = createHarness('none');
  harness.env.SOURCE_TO_BREAK = join(harness.sourceDir, 'microsoft-prod.list');
  let retainedBackup = null;
  try {
    const result = runInstall(harness.env);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /could not restore apt source/);
    const match = result.stderr.match(/apt source backup retained at (.+); restore it manually\\./);
    assert.ok(match, result.stderr);
    retainedBackup = match[1];
    assert.ok(existsSync(retainedBackup), 'failed restore backup must remain available');
    assert.ok(readdirSync(retainedBackup).some(name => name.endsWith('microsoft-prod.list')));
    assert.ok(existsSync(join(harness.sourceDir, 'microsoft-azure.list')), 'the other source must still be restored');
    assert.equal(existsSync(join(harness.sourceDir, 'microsoft-prod.list')), false);
  } finally {
    if (retainedBackup) cleanup(retainedBackup);
    cleanup(harness.root);
  }
});
