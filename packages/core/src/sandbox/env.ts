/**
 * Env allow-list + phát hiện cơ chế cách ly (M6).
 *
 * Nguyên tắc env (như session box + M1/M2):
 *  - KHÔNG BAO GIỜ copy toàn bộ `process.env` của host vào box.
 *  - Chỉ các biến trong allow-list mới được đưa vào, và giá trị phải do
 *    caller đưa rõ ràng (caller lấy từ Vault — xem `vaultSecrets`).
 *  - Tên biến trông giống secret (KEY/TOKEN/SECRET/PASSWORD/...) bị
 *    từ chối khỏi allow-list, TRỪ khi giá trị được đưa qua
 *    `vaultSecrets` (đường Vault có kiểm soát, không qua env host).
 *  - Biến auth riêng của CLI (vd `CLAUDE_CODE_*`, `CODEX_*`) cũng chỉ
 *    đi qua đường này — M1/M2 đã làm vậy với `sanitizeEnvForCli`.
 *
 * Biến mặc định an toàn (không secret, cần cho shell chạy đúng):
 * PATH, HOME (trỏ vào box), TMPDIR (trỏ vào box), LANG, LC_ALL, TERM,
 * USER, SHELL, NO_COLOR, FORCE_COLOR, OPENBOT_BOX_ID, OPENBOT_BOT_ID.
 */

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { IsolationInfo, IsolationKind } from './types';

const SECRET_NAME_RE = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|BEARER|SESSION|COOKIE/i;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Biến không secret, luôn được phép (giá trị do box tự đặt). */
export const DEFAULT_BOX_ENV_VARS = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'TERM',
  'USER',
  'SHELL',
  'NO_COLOR',
  'FORCE_COLOR',
  'OPENBOT_BOX_ID',
  'OPENBOT_BOT_ID',
] as const;

/** Giá trị mặc định cho các biến box tự đặt (PATH giữ của host đã lọc). */
export function defaultBoxEnvValues(box: {
  id: string;
  botId: string;
  workspaceDir: string;
  dir: string;
}): Record<string, string> {
  return {
    PATH: process.env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: box.workspaceDir,
    TMPDIR: `${box.dir}/tmp`,
    LANG: process.env['LANG'] ?? 'en_US.UTF-8',
    LC_ALL: process.env['LC_ALL'] ?? 'en_US.UTF-8',
    TERM: process.env['TERM'] ?? 'xterm-256color',
    USER: process.env['USER'] ?? 'open-bot',
    SHELL: '/bin/sh',
    OPENBOT_BOX_ID: box.id,
    OPENBOT_BOT_ID: box.botId,
  };
}

/**
 * Validate tên biến allow-list: đúng dạng identifier, không trông giống
 * secret. Trả allow-list đã dedupe + sort. Ném Error rõ ràng khi sai.
 */
export function validateBoxEnvNames(varNames: string[]): string[] {
  const out: string[] = [];
  for (const name of varNames) {
    if (!ENV_NAME_RE.test(name)) {
      throw new Error(`Invalid env var name "${name}".`);
    }
    if (SECRET_NAME_RE.test(name)) {
      throw new Error(
        `Env var name "${name}" looks like a secret and is not allowed in a box allowlist. ` +
          `Pass its value through Vault (vaultSecrets) instead of the host environment.`,
      );
    }
    if (!out.includes(name)) out.push(name);
  }
  return out.sort();
}

export interface BuildBoxEnvOptions {
  /** Tên biến cho phép thêm (ngoài biến mặc định). */
  allowlist?: string[];
  /**
   * Giá trị env do caller đưa rõ ràng (vd lấy từ Vault). Key phải là
   * tên biến hợp lệ; giá trị secret CHỈ đi đường này, không qua env host.
   */
  values?: Record<string, string>;
  /**
   * Giá trị lấy từ Vault (đặt tên riêng cho rõ nguồn): hợp nhất vào
   * `values` — secret qua Vault được phép mang tên giống secret.
   */
  vaultSecrets?: Record<string, string>;
}

/**
 * Dựng env cho tiến trình trong box: chỉ biến mặc định + allow-list +
 * giá trị caller đưa rõ ràng. Biến lạ trong `process.env` KHÔNG BAO
 * GIỜ lọt vào. Giá trị từ `values`/`vaultSecrets` thắng giá trị mặc định.
 */
export function buildBoxEnv(
  box: { id: string; botId: string; workspaceDir: string; dir: string },
  opts: BuildBoxEnvOptions = {},
): Record<string, string> {
  const extra = validateBoxEnvNames(opts.allowlist ?? []);
  const env: Record<string, string> = {};
  // Biến mặc định (giá trị box tự đặt — không lấy secret từ host).
  for (const [key, value] of Object.entries(defaultBoxEnvValues(box))) {
    env[key] = value;
  }
  // Biến allow-list thêm: chỉ lấy từ `values` do caller đưa rõ ràng;
  // không có giá trị thì KHÔNG đưa vào (không đọc process.env).
  for (const name of extra) {
    const fromValues = opts.values?.[name];
    const fromVault = opts.vaultSecrets?.[name];
    if (fromVault !== undefined) env[name] = fromVault;
    else if (fromValues !== undefined) env[name] = fromValues;
  }
  // Vault secrets: cho phép cả tên giống secret (đường Vault có kiểm soát).
  for (const [name, value] of Object.entries(opts.vaultSecrets ?? {})) {
    if (!ENV_NAME_RE.test(name)) {
      throw new Error(`Invalid env var name "${name}" in vaultSecrets.`);
    }
    env[name] = value;
  }
  // Values thường: tên giống secret bị từ chối (phải đi đường Vault).
  for (const name of Object.keys(opts.values ?? {})) {
    if (SECRET_NAME_RE.test(name)) {
      throw new Error(
        `Env var "${name}" looks like a secret — pass it via vaultSecrets (Vault), not values.`,
      );
    }
  }
  return env;
}

// --- Phát hiện cơ chế cách ly -----------------------------------------------

/**
 * True khi binary có mặt trên PATH (chạy `<cmd> --version`, timeout 5s).
 * Dùng để dò backend (bwrap/unshare/prlimit...) — không chạy gì khác.
 *
 * v144 fix (production): spawn có thể lỗi NHẤT THỜI dưới tải (EAGAIN
 * khi fork, timeout...) — lỗi đó KHÔNG có nghĩa là binary không có mặt.
 * Chỉ ENOENT (thật sự không tìm thấy binary) mới kết luận false ngay;
 * mọi lỗi khác đều thử lại tối đa 3 lần, nghỉ 100ms giữa các lần, rồi
 * mới kết luận false. Nếu không, một lần fork lỗi thoáng qua sẽ làm
 * cả suite báo sai isolation (bwrap -> unshare/local) như ở r3.
 */
export function commandAvailable(cmd: string): boolean {
  return commandExists(cmd);
}

function commandExists(cmd: string): boolean {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      execFileSync(cmd, ['--version'], { stdio: 'ignore', timeout: 5000 });
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === 'ENOENT') return false;
      if (attempt === 2) return false;
      // Nghỉ đồng bộ ngắn trước khi thử lại (probe chạy đồng bộ).
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  return false;
}

/**
 * A binary being on PATH does not mean this kernel permits it to create the
 * namespaces used by Open Bot. Probe the mount + PID namespace shape used by
 * BotBoxManager, with a throwaway workspace and a bounded deadline.
 */
interface RuntimeIsolationCapabilities {
  bwrapInstalled: boolean;
  bwrap: boolean;
  unshareInstalled: boolean;
  unshare: boolean;
  sandboxExecInstalled: boolean;
  sandboxExec: boolean;
}

const SANDBOX_PROBE_MARKER = 'OPENBOT_SANDBOX_RUNTIME_PROBE_OK';
let runtimeCapabilitiesCache:
  | { key: string; value: RuntimeIsolationCapabilities }
  | undefined;

function retryRuntimeProbe(probe: () => boolean): boolean {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (probe()) return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') return false;
    }
    if (attempt < 2) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  return false;
}

function probeBwrapRuntime(): boolean {
  return retryRuntimeProbe(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-bwrap-probe-'));
    const workspace = path.join(root, 'workspace');
    const tmp = path.join(root, 'tmp');
    fs.mkdirSync(workspace);
    fs.mkdirSync(tmp);
    try {
      const output = execFileSync('bwrap', [
        '--ro-bind', '/usr', '/usr',
        '--ro-bind', '/bin', '/bin',
        '--ro-bind', '/lib', '/lib',
        '--ro-bind', '/lib64', '/lib64',
        '--ro-bind', '/etc', '/etc',
        '--dev', '/dev',
        '--tmpfs', '/tmp',
        '--bind', workspace, workspace,
        '--bind', tmp, tmp,
        '--chdir', workspace,
        '--unshare-pid',
        '--die-with-parent',
        '--',
        '/usr/bin/printf',
        SANDBOX_PROBE_MARKER,
      ], {
        cwd: workspace,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 1_500,
      });
      return output.trim() === SANDBOX_PROBE_MARKER;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

function probeUnshareRuntime(): boolean {
  return retryRuntimeProbe(() => {
    const output = execFileSync('unshare', [
      '--user', '--map-root-user', '--pid', '--fork',
      '/usr/bin/printf', SANDBOX_PROBE_MARKER,
    ], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 1_500,
    });
    return output.trim() === SANDBOX_PROBE_MARKER;
  });
}

function probeSandboxExecRuntime(): boolean {
  return retryRuntimeProbe(() => {
    const output = execFileSync('sandbox-exec', [
      '-p', '(version 1)(allow default)',
      '/usr/bin/printf', SANDBOX_PROBE_MARKER,
    ], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 1_500,
    });
    return output.trim() === SANDBOX_PROBE_MARKER;
  });
}

function getRuntimeIsolationCapabilities(): RuntimeIsolationCapabilities {
  const cacheKey = process.platform + '|' + (process.env.PATH ?? '');
  if (runtimeCapabilitiesCache?.key === cacheKey) return runtimeCapabilitiesCache.value;

  const bwrapInstalled = process.platform === 'linux' && commandExists('bwrap');
  const unshareInstalled = process.platform === 'linux' && commandExists('unshare');
  const sandboxExecInstalled = process.platform === 'darwin' && commandExists('sandbox-exec');
  const value: RuntimeIsolationCapabilities = {
    bwrapInstalled,
    bwrap: bwrapInstalled && probeBwrapRuntime(),
    unshareInstalled,
    unshare: unshareInstalled && probeUnshareRuntime(),
    sandboxExecInstalled,
    sandboxExec: sandboxExecInstalled && probeSandboxExecRuntime(),
  };
  runtimeCapabilitiesCache = { key: cacheKey, value };
  return value;
}

/**
 * Detect only a backend that can actually create its required namespace on
 * this host, not merely a binary whose --version command succeeds.
 */
export function detectIsolation(): IsolationInfo {
  const capabilities = getRuntimeIsolationCapabilities();
  if (process.platform === 'linux') {
    if (capabilities.bwrap) {
      return {
        kind: 'bwrap',
        isolated: true,
        detail: 'bwrap runtime probe passed (mount + pid namespace available)',
      };
    }
    if (capabilities.unshare) {
      return {
        kind: 'unshare',
        isolated: true,
        detail: 'unshare runtime probe passed (user + pid namespace; no mount confinement)',
      };
    }
    const installed = capabilities.bwrapInstalled || capabilities.unshareInstalled;
    return {
      kind: 'none',
      isolated: false,
      detail: installed
        ? 'none — sandbox binaries are installed, but this kernel denied namespace creation'
        : 'none — no bwrap/unshare sandbox binary is installed',
      warning: installed
        ? 'Box runs fail-closed for isolation-required work: bwrap/unshare binaries exist, but the kernel denied the runtime namespace probe.'
        : 'Box runs without isolation on this Linux host (bubblewrap/unshare are missing). Install bubblewrap and enable user/mount namespaces.',
    };
  }
  if (process.platform === 'darwin') {
    if (capabilities.sandboxExec) {
      return {
        kind: 'sandbox-exec',
        isolated: true,
        detail: 'sandbox-exec runtime probe passed (macOS Seatbelt profile)',
      };
    }
    return {
      kind: 'none',
      isolated: false,
      detail: capabilities.sandboxExecInstalled
        ? 'none — sandbox-exec exists but could not launch a Seatbelt-protected command'
        : 'none — sandbox-exec is not installed',
      warning: 'Box runs fail-closed for isolation-required work until a Seatbelt runtime probe succeeds.',
    };
  }
  return {
    kind: 'none',
    isolated: false,
    detail: 'none — Windows does not yet have a supported equivalent sandbox backend',
    warning:
      'Box runs without OS isolation on Windows; only workspace separation, env allow-list and timeout/write limits apply.',
  };
}

/** True only when the selected backend has passed a bounded runtime probe. */
export function isolationKindAvailable(kind: IsolationKind): boolean {
  if (kind === 'none') return true;
  const capabilities = getRuntimeIsolationCapabilities();
  if (kind === 'bwrap') return capabilities.bwrap;
  if (kind === 'unshare') return capabilities.unshare;
  if (kind === 'sandbox-exec') return capabilities.sandboxExec;
  return false;
}
