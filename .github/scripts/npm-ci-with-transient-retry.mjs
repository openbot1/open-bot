/**
 * Install locked dependencies with bounded retries for transient network
 * failures in native postinstall downloads (notably Electron's binary host).
 * Deterministic npm/package/script failures stop immediately.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const MAX_LOG_CHARS = 256_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 10_000;

const TRANSIENT_NETWORK_FAILURE = /HTTPError:[ ]*Response code 5[0-9][0-9]|HTTP[ ]+5[0-9][0-9]|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|ENOTFOUND|ERR_SOCKET_TIMEOUT|socket hang up|network timeout/i;

export function isTransientInstallFailure(output) {
  return typeof output === 'string' && TRANSIENT_NETWORK_FAILURE.test(output);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runInstallAttempt({
  spawnImpl,
  writeStdout,
  writeStderr,
}) {
  const child = spawnImpl('npm', ['ci'], {
    cwd: process.cwd(),
    stdio: ['inherit', 'pipe', 'pipe'],
    // GitHub's Windows hosted runner exposes npm.cmd through its shell.
    shell: process.platform === 'win32',
  });
  let output = '';

  const appendOutput = (chunk, write) => {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    output = (output + text).slice(-MAX_LOG_CHARS);
    write(chunk);
  };
  child.stdout?.on('data', (chunk) => appendOutput(chunk, writeStdout));
  child.stderr?.on('data', (chunk) => appendOutput(chunk, writeStderr));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (code, extra = '') => {
      if (settled) return;
      settled = true;
      resolve({ code: Number.isInteger(code) ? code : 1, output: (output + extra).slice(-MAX_LOG_CHARS) });
    };
    child.once('error', (error) => finish(1, String(error)));
    child.once('close', (code) => finish(code));
  });
}

export async function runNpmCi({
  spawnImpl = spawn,
  sleepImpl = sleep,
  writeStdout = (chunk) => process.stdout.write(chunk),
  writeStderr = (chunk) => process.stderr.write(chunk),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
} = {}) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    throw new RangeError('maxAttempts must be an integer between 1 and 5');
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = await runInstallAttempt({ spawnImpl, writeStdout, writeStderr });
    if (result.code === 0) return 0;

    const transient = isTransientInstallFailure(result.output);
    if (!transient || attempt === maxAttempts) return result.code;

    writeStderr(
      `
Transient network failure during npm ci (attempt ${attempt}/${maxAttempts}); retrying after ${retryDelayMs * attempt}ms.
`,
    );
    await sleepImpl(retryDelayMs * attempt);
  }
  return 1;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  runNpmCi()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error('npm ci retry wrapper failed:', error);
      process.exitCode = 1;
    });
}
