/**
 * Workspace — handle agent cầm + Manager vòng đời (v1.03, Đội T4).
 *
 * Agent code chỉ gọi `Workspace`: `exec` / `readFile` / `writeFile`
 * / `listFiles` / `snapshot` / `restore` / `quotaStatus`. Đổi backend
 * (local ↔ container) không đổi một dòng code agent — factory
 * `createWorkspaceBackend` chọn backend theo `meta.backend`, và
 * `WorkspaceManager.create` fallback về local (đánh dấu `degraded`)
 * khi container runtime không có trên máy.
 *
 * Mọi lần exec đi qua 3 lớp kiểm tra, theo thứ tự:
 * 1. `WorkspaceUsageWindow.checkRun` — quota cửa sổ (wall/write/disk).
 * 2. `WorkspaceExecGuard.checkExec` — mẫu lệnh nguy hiểm + exec đồng
 *    thời + allowlist/profile của sandbox enforcer.
 * 3. Backend exec — giới hạn per-run (timeout/cap ghi/cap output) +
 *    cách ly thật (bwrap/unshare/container).
 * Sau exec: ghi nhận usage, đo lại đĩa thật, lưu meta. Từ chối ở
 * lớp 1/2 thì không spawn tiến trình nào (fail-closed).
 *
 * Meta bền: `<root>/<id>/workspace.json` (quota + usage + status).
 * File agent nằm trong `filesDir` của backend (local: box workspace;
 * container: thư mục bind-mount). Snapshot nằm trong
 * `<root>/<id>/snapshots/` (xem snapshot.ts).
 */

import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { SandboxAuditLogger } from '../sandbox/audit';
import { SandboxDeniedError } from '../sandbox/enforce';
import { getBuiltinSandboxProfile, SANDBOX_PROFILE_STANDARD } from '../sandbox/profiles';
import { BOXES_REL_DIR, dirFileCount, dirSizeBytes } from '../sandbox/box';
import type { WorkspaceSnapshotMeta } from './types';
import type {
  CreateWorkspaceOptions,
  WorkspaceBackend,
  WorkspaceBackendKind,
  WorkspaceEntry,
  WorkspaceExecOptions,
  WorkspaceExecResult,
  WorkspaceHostBudget,
  WorkspaceMeta,
  WorkspaceQuota,
  WorkspaceStatusView,
} from './types';
import { ContainerWorkspaceBackend, type ContainerRunner } from './container';
import { WorkspaceExecGuard } from './hardening';
import { LocalWorkspaceBackend, boxIdForWorkspace } from './local';
import { resolveWithinRoot, toRelPath } from './paths';
import {
  WorkspaceQuotaLedger,
  WorkspaceUsageWindow,
  defaultHostBudget,
  freshWorkspaceUsage,
  resolveWorkspaceQuota,
  validateWorkspaceQuota,
} from './quota';
import { WorkspaceSnapshotStore } from './snapshot';

export const WORKSPACE_META_FILE = 'workspace.json';
export const WORKSPACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** Số snapshot giữ lại mặc định mỗi workspace (xem snapshot.ts). */
export const DEFAULT_WORKSPACE_MAX_SNAPSHOTS = 10;
/** Shared cap across every Workspace handle opened for the same persisted directory. */
const DEFAULT_WORKSPACE_MAX_CONCURRENT_EXECS = 4;

// WorkspaceManager.get() deliberately creates a fresh Workspace instance, and
// workspaceTools may create a fresh manager for each tool invocation. Keep
// active exec counts shared by all instances in this Node process, keyed by
// the persisted workspace directory rather than by the Workspace object.
const activeWorkspaceExecCounts = new Map<string, number>();
// Execs may complete out of order across distinct Workspace handles. Serialize
// only their short metadata reconciliation section so each completion merges
// into the latest persisted usage snapshot instead of overwriting counters
// from a stale handle-local window.
const workspaceUsageUpdateQueues = new Map<string, Promise<void>>();

async function withSerializedWorkspaceUsageUpdate<T>(
  meta: WorkspaceMeta,
  update: () => T | Promise<T>,
): Promise<T> {
  const key = path.resolve(meta.dir);
  const previous = workspaceUsageUpdateQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const tail = previous.then(() => current);
  workspaceUsageUpdateQueues.set(key, tail);
  await previous;
  try {
    return await update();
  } finally {
    release();
    if (workspaceUsageUpdateQueues.get(key) === tail) {
      workspaceUsageUpdateQueues.delete(key);
    }
  }
}

function activeExecCountFor(meta: WorkspaceMeta): number {
  return activeWorkspaceExecCounts.get(path.resolve(meta.dir)) ?? 0;
}

function acquireActiveExecFor(meta: WorkspaceMeta): () => void {
  const key = path.resolve(meta.dir);
  const active = activeWorkspaceExecCounts.get(key) ?? 0;
  if (active >= DEFAULT_WORKSPACE_MAX_CONCURRENT_EXECS) {
    throw new SandboxDeniedError(
      'exec',
      meta.id,
      `too many concurrent execs (${active}/${DEFAULT_WORKSPACE_MAX_CONCURRENT_EXECS})`,
    );
  }
  activeWorkspaceExecCounts.set(key, active + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (activeWorkspaceExecCounts.get(key) ?? 1) - 1;
    if (remaining > 0) activeWorkspaceExecCounts.set(key, remaining);
    else activeWorkspaceExecCounts.delete(key);
  };
}

export function validateWorkspaceId(id: string): void {
  if (!WORKSPACE_ID_RE.test(id) || id.includes('..')) {
    throw new Error(`Invalid workspace id "${id}": use letters, digits, ".", "-" and "_" only.`);
  }
}

export interface WorkspaceManagerOptions {
  /** Thư mục gốc chứa mọi workspace (`<root>/<id>/...`). */
  rootDir: string;
  /** Ngân sách host (mặc định dò từ máy bằng defaultHostBudget). */
  hostBudget?: WorkspaceHostBudget;
  /** Sandbox profile áp cho exec (mặc định 'standard'). */
  profile?: string;
  /** Env allow-list thêm cho exec. */
  envAllowlist?: string[];
  /** Image container (mặc định 'alpine:latest'). */
  containerImage?: string;
  /** Runner container (mặc định defaultContainerRunner; test inject fake). */
  containerRunner?: ContainerRunner;
  /** Số snapshot giữ lại mỗi workspace (mặc định 10). */
  maxSnapshots?: number;
  /** Nơi ghi cảnh báo (mặc định im lặng). */
  logger?: { warn(message: string): void };
}

/** Factory backend — agent/manager không tự `new` backend lẻ. */
export function createWorkspaceBackend(
  kind: WorkspaceBackendKind,
  options: WorkspaceManagerOptions,
): WorkspaceBackend {
  if (kind === 'container') {
    return new ContainerWorkspaceBackend({
      rootDir: options.rootDir,
      ...(options.containerImage ? { image: options.containerImage } : {}),
      ...(options.containerRunner ? { runner: options.containerRunner } : {}),
      ...(options.logger ? { logger: options.logger } : {}),
    });
  }
  return new LocalWorkspaceBackend({
    rootDir: options.rootDir,
    ...(options.envAllowlist ? { envAllowlist: options.envAllowlist } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
}

function readMetaFile(metaPath: string): WorkspaceMeta {
  const stat = fs.lstatSync(metaPath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`workspace metadata must be a regular file: ${metaPath}`);
  }
  const meta: WorkspaceMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  if (!meta.id || !meta.dir || !meta.filesDir || !meta.quota) {
    throw new Error(`invalid workspace meta: ${metaPath}`);
  }
  return meta;
}

/** Reject symlinks in any persisted path below the manager's trusted root. */
function assertNoSymlinkComponents(root: string, target: string, label: string): void {
  const rootPath = path.resolve(root);
  const rootStat = fs.lstatSync(rootPath);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`${label} root is not a regular directory`);
  }
  const targetPath = path.resolve(target);
  const relative = path.relative(rootPath, targetPath);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes workspace manager root`);
  }

  let current = rootPath;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink()) {
        throw new Error(`${label} contains a symbolic link: ${current}`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') break;
      throw err;
    }
  }
}

function writeMetaFileAtomic(meta: WorkspaceMeta): void {
  const metaPath = path.join(meta.dir, WORKSPACE_META_FILE);
  fs.mkdirSync(meta.dir, { recursive: true });
  const tmpPath = `${metaPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, metaPath);
}

/**
 * Một workspace đang mở — handle mà agent cầm. Mọi phương thức đều
 * kiểm tra guard/quota trước khi chạm backend hay đĩa.
 */
export class Workspace {
  readonly meta: WorkspaceMeta;
  private readonly backend: WorkspaceBackend;
  private readonly guard: WorkspaceExecGuard;
  private readonly snapshots: WorkspaceSnapshotStore;
  private readonly saveMeta: (meta: WorkspaceMeta) => void;

  constructor(
    meta: WorkspaceMeta,
    backend: WorkspaceBackend,
    options: {
      profileName?: string;
      maxSnapshots?: number;
      audit?: SandboxAuditLogger;
      saveMeta: (meta: WorkspaceMeta) => void;
    },
  ) {
    this.meta = meta;
    this.backend = backend;
    this.snapshots = new WorkspaceSnapshotStore(options.maxSnapshots ?? DEFAULT_WORKSPACE_MAX_SNAPSHOTS);
    this.saveMeta = options.saveMeta;
    // Profile của workspace (ghi trong meta lúc create) thắng profile
    // mặc định của manager; meta cũ chưa có profile thì dùng 'standard'.
    const profile =
      getBuiltinSandboxProfile(meta.profile ?? options.profileName ?? 'standard') ??
      SANDBOX_PROFILE_STANDARD;
    this.guard = new WorkspaceExecGuard({
      profile,
      maxConcurrentExecs: DEFAULT_WORKSPACE_MAX_CONCURRENT_EXECS,
      ...(meta.botId ? { botId: meta.botId } : {}),
      ...(options.audit ? { audit: options.audit } : {}),
    });
  }

  get id(): string {
    return this.meta.id;
  }

  get backendKind(): WorkspaceBackendKind {
    return this.backend.kind;
  }

  get filesDir(): string {
    return this.meta.filesDir;
  }

  get quota(): WorkspaceMeta['quota'] {
    return { ...this.meta.quota };
  }

  /** Persist a measured usage snapshot after a guarded non-exec operation. */
  refreshUsage(): WorkspaceMeta['usage'] {
    if (activeExecCountFor(this.meta) > 0) {
      throw new Error('cannot refresh workspace usage while workspace commands are running');
    }
    return this.measureAndSaveUsage();
  }

  /**
   * Reconcile one exec completion against the latest persisted metadata.
   * Different handles may start from the same usage snapshot and finish in
   * either order; the process-shared queue prevents a later stale handle from
   * erasing an earlier run/wall-time increment.
   */
  private recordExecCompletion(result: WorkspaceExecResult): Promise<WorkspaceMeta['usage']> {
    return withSerializedWorkspaceUsageUpdate(this.meta, () => {
      const persisted = readMetaFile(path.join(this.meta.dir, WORKSPACE_META_FILE));
      if (
        persisted.id !== this.meta.id ||
        path.resolve(persisted.dir) !== path.resolve(this.meta.dir) ||
        path.resolve(persisted.filesDir) !== path.resolve(this.meta.filesDir)
      ) {
        throw new Error('workspace metadata identity changed during exec completion');
      }

      const dir = persisted.filesDir;
      const measured = fs.existsSync(dir)
        ? { diskBytes: dirSizeBytes(dir), fileCount: dirFileCount(dir) }
        : { diskBytes: 0, fileCount: 0 };
      // Count net disk growth since the last persisted measurement. If
      // concurrent execs write before the first one completes, that first
      // serialized completion observes the aggregate growth once; subsequent
      // completions still add their own run and wall-time counters.
      const written = Math.max(0, measured.diskBytes - persisted.usage.diskBytes);
      const window = new WorkspaceUsageWindow(persisted.quota, persisted.usage);
      window.setMeasured(measured.diskBytes, measured.fileCount);
      window.recordRun(written, result.durationMs);
      persisted.lastIsolation = result.isolation;
      persisted.usage = window.current;
      persisted.updatedAt = new Date().toISOString();
      this.saveMeta(persisted);
      Object.assign(this.meta, persisted);
      return { ...persisted.usage };
    });
  }

  private measureAndSaveUsage(): WorkspaceMeta['usage'] {
    const dir = this.meta.filesDir;
    const measured = fs.existsSync(dir)
      ? { diskBytes: dirSizeBytes(dir), fileCount: dirFileCount(dir) }
      : { diskBytes: 0, fileCount: 0 };
    const window = new WorkspaceUsageWindow(this.meta.quota, this.meta.usage);
    window.setMeasured(measured.diskBytes, measured.fileCount);
    this.meta.usage = window.current;
    this.meta.updatedAt = new Date().toISOString();
    this.saveMeta(this.meta);
    return { ...this.meta.usage };
  }

  /** Chạy một lệnh trong workspace (qua guard + quota + backend). */
  async exec(command: string, args: string[] = [], opts: WorkspaceExecOptions = {}): Promise<WorkspaceExecResult> {
    const startedAt = Date.now();
    const window = new WorkspaceUsageWindow(this.meta.quota, this.meta.usage);
    const fail = (stderr: string, extra: Partial<WorkspaceExecResult> = {}): WorkspaceExecResult => ({
      workspaceId: this.meta.id,
      command,
      args: [...args],
      isolation: this.meta.lastIsolation ?? { kind: 'none', isolated: false, detail: 'none — not run yet' },
      exitCode: null,
      signal: null,
      stdout: '',
      stderr,
      timedOut: false,
      writeCapExceeded: false,
      quotaDenied: true,
      workspaceBytes: this.meta.usage.diskBytes,
      durationMs: Date.now() - startedAt,
      ...extra,
    });
    // Lớp 1: quota cửa sổ — từ chối trước khi spawn.
    const allowed = window.checkRun();
    if (!allowed.allowed) return fail(`workspace quota denied: ${allowed.reason}`);
    // Lớp 2: guard — mẫu nguy hiểm + exec đồng thời + allowlist.
    // QUAN TRỌNG: guard kiểm tra toàn bộ command line (command +
    // args nối lại) — chỉ kiểm tra tên program thì `rm -rf /` sẽ
    // lọt qua vì guard chỉ thấy `rm`.
    let releaseSlot: (() => void) | undefined;
    let releaseSharedExec: (() => void) | undefined;
    try {
      this.guard.checkExec([command, ...args].join(' '));
      releaseSlot = this.guard.acquireExecSlot();
      releaseSharedExec = acquireActiveExecFor(this.meta);
    } catch (err) {
      // If either guard acquisition fails after the other was acquired, do not
      // leave a stale active-exec count that would block snapshots forever.
      releaseSharedExec?.();
      releaseSlot?.();
      if (err instanceof SandboxDeniedError) {
        return fail(`sandbox denied exec: ${err.message}`, { quotaDenied: false });
      }
      throw err;
    }
    try {
      // Lớp 3: backend exec (timeout/cap ghi/cap output + cách ly thật).
      const result = await this.backend.exec(this.meta, command, args, opts);
      await this.recordExecCompletion(result);
      return result;
    } finally {
      releaseSharedExec?.();
      releaseSlot?.();
    }
  }

  /** Đọc file trong workspace (guard + symlink check). */
  readFile(relPath: string): string {
    if (activeExecCountFor(this.meta) > 0) {
      throw new Error('cannot read workspace files while workspace commands are running');
    }
    this.guard.checkRead(this.meta.filesDir, relPath);
    const target = resolveWithinRoot(this.meta.filesDir, relPath, true);
    return fs.readFileSync(target, 'utf8');
  }

  /** Ghi file trong workspace (guard + quota ghi + symlink check). */
  writeFile(relPath: string, content: string): void {
    if (activeExecCountFor(this.meta) > 0) {
      throw new Error('cannot write workspace files while workspace commands are running');
    }
    this.guard.checkWrite(this.meta.filesDir, relPath);
    const window = new WorkspaceUsageWindow(this.meta.quota, this.meta.usage);
    const check = window.checkWrite(Buffer.byteLength(content, 'utf8'));
    if (!check.allowed) throw new Error(`workspace quota denied: ${check.reason}`);
    const target = resolveWithinRoot(this.meta.filesDir, relPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    this.refreshUsage();
  }

  /** Liệt kê file/thư mục trong workspace (đệ quy, tối đa 200 entry). */
  listFiles(relPath = '.'): WorkspaceEntry[] {
    if (activeExecCountFor(this.meta) > 0) {
      throw new Error('cannot list workspace files while workspace commands are running');
    }
    const target = resolveWithinRoot(this.meta.filesDir, relPath, true);
    const out: WorkspaceEntry[] = [];
    const walk = (dir: string): void => {
      if (out.length >= 200) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (out.length >= 200) return;
        const full = path.join(dir, entry.name);
        const rel = toRelPath(this.meta.filesDir, full);
        if (entry.isDirectory()) {
          out.push({
            name: entry.name,
            relPath: rel,
            kind: 'dir',
            sizeBytes: 0,
            modifiedAt: fs.statSync(full).mtime.toISOString(),
          });
          walk(full);
        } else if (entry.isFile()) {
          const stat = fs.statSync(full);
          out.push({
            name: entry.name,
            relPath: rel,
            kind: 'file',
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        }
      }
    };
    walk(target);
    return out;
  }

  /** Chụp snapshot workspace hiện tại. */
  createSnapshot(name?: string): WorkspaceSnapshotMeta {
    // A live workspace command can replace a checked path with a symlink while
    // snapshot.ts is copying the tree. Refuse the operation until exec has settled.
    if (activeExecCountFor(this.meta) > 0) {
      throw new Error('cannot create a workspace snapshot while workspace commands are running');
    }
    return this.snapshots.create(this.meta, name);
  }

  /** Liệt kê snapshot (mới nhất trước). */
  listSnapshots(): WorkspaceSnapshotMeta[] {
    return this.snapshots.list(this.meta);
  }

  /** Khôi phục workspace về snapshot (có rollback khi lỗi). */
  restoreSnapshot(snapshotId: string): WorkspaceSnapshotMeta {
    // Restore moves and rewrites filesDir synchronously; never race an agent
    // process that may still be writing there or replacing path components.
    if (activeExecCountFor(this.meta) > 0) {
      throw new Error('cannot restore a workspace snapshot while workspace commands are running');
    }
    const restored = this.snapshots.restore(this.meta, snapshotId);
    this.refreshUsage();
    return restored;
  }

  /** Xoá một snapshot. */
  deleteSnapshot(snapshotId: string): boolean {
    return this.snapshots.delete(this.meta, snapshotId);
  }

  /** Trạng thái tổng hợp cho UI/log. */
  status(): WorkspaceStatusView {
    const usage = this.refreshUsage();
    return {
      id: this.meta.id,
      name: this.meta.name,
      botId: this.meta.botId,
      backend: this.meta.backend,
      status: this.meta.status,
      ...(this.meta.degradedReason ? { degradedReason: this.meta.degradedReason } : {}),
      profile: this.meta.profile ?? 'standard',
      isolation: this.meta.lastIsolation ?? null,
      quota: { ...this.meta.quota },
      usage,
      snapshotCount: this.snapshots.list(this.meta).length,
      createdAt: this.meta.createdAt,
      updatedAt: this.meta.updatedAt,
    };
  }
}

/**
 * Vòng đời workspace: create/get/list/destroy + ledger quota tổng.
 * Manager giữ ledger trong bộ nhớ (nạp từ đĩa lúc khởi tạo) — tạo
 * manager mới (vd mỗi lần tool chạy) vẫn thấy đúng quota đã cấp vì
 * meta đọc lại từ đĩa.
 */
export class WorkspaceManager {
  readonly rootDir: string;
  private readonly options: WorkspaceManagerOptions;
  private readonly ledger: WorkspaceQuotaLedger;
  private readonly audit?: SandboxAuditLogger;

  constructor(options: WorkspaceManagerOptions) {
    this.rootDir = options.rootDir;
    this.options = options;
    const budget = options.hostBudget ?? defaultHostBudget();
    this.ledger = new WorkspaceQuotaLedger(budget);
    try {
      const existingRootStat = fs.lstatSync(this.rootDir);
      if (!existingRootStat.isDirectory() || existingRootStat.isSymbolicLink()) {
        throw new Error('workspace manager root must be a regular directory');
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    fs.mkdirSync(this.rootDir, { recursive: true });
    const rootStat = fs.lstatSync(this.rootDir);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
      throw new Error('workspace manager root must be a regular directory');
    }
    this.audit = new SandboxAuditLogger(path.join(this.rootDir, 'audit.log'));
    // Nạp quota đã cấp của workspace còn active vào ledger.
    for (const meta of this.listMetas()) {
      if (meta.status === 'active' || meta.status === 'degraded') {
        try {
          this.ledger.allocate(meta.id, meta.quota);
        } catch {
          // Meta cũ vượt ngân sách hiện tại (vd máy đổi) — giữ workspace
          // nhưng không cấp thêm; create mới sẽ bị từ chối tới khi đủ chỗ.
        }
      }
    }
  }

  get hostBudget(): WorkspaceHostBudget {
    return this.ledger.hostBudget;
  }

  get allocated(): { cpuCores: number; ramBytes: number; diskBytes: number; workspaces: number } {
    return this.ledger.allocated;
  }

  get remainingBudget(): WorkspaceHostBudget {
    return this.ledger.remaining;
  }

  /** Tạo workspace mới (từ chối khi hết ngân sách host). */
  create(opts: CreateWorkspaceOptions = {}): Workspace {
    const id = opts.id?.trim() ? opts.id.trim() : `ws-${randomUUID().slice(0, 8)}`;
    validateWorkspaceId(id);
    // Never prepare a new workspace through a pre-existing symlinked directory.
    assertNoSymlinkComponents(this.rootDir, path.join(this.rootDir, id), 'workspace directory');
    const workspaceDir = path.join(this.rootDir, id);
    const metaPath = path.join(workspaceDir, WORKSPACE_META_FILE);
    if (fs.existsSync(workspaceDir) || fs.existsSync(metaPath)) {
      // Orphaned snapshots/backups without workspace.json are still user data;
      // never adopt them silently under a newly created workspace identity.
      throw new Error(`workspace "${id}" already exists`);
    }
    const quota = resolveWorkspaceQuota(opts.quota ?? {}, this.ledger.hostBudget);
    const problems = validateWorkspaceQuota(quota);
    if (problems.length > 0) throw new Error(`invalid workspace quota: ${problems.join('; ')}`);
    // Validate profile TRƯỚC khi cấp ledger (tránh rò rỉ quota khi create lỗi sau đó).
    const profileName = opts.profile?.trim().toLowerCase() || 'standard';
    const profile = getBuiltinSandboxProfile(profileName);
    if (!profile) throw new Error(`unknown sandbox profile "${opts.profile}"`);
    this.ledger.allocate(id, quota);
    const requestedBackend = opts.backend ?? 'local';
    let backend = createWorkspaceBackend(requestedBackend, this.options);
    let status: WorkspaceMeta['status'] = 'active';
    let degradedReason: string | undefined;
    let effectiveBackend = requestedBackend;
    if (!backend.available) {
      // Fallback trung thực: container không có thì chạy local, đánh
      // dấu degraded + lý do — không bao giờ giả vờ đã container.
      degradedReason =
        backend.unavailableReason ??
        `container backend "${requestedBackend}" is unavailable — fell back to local execution`;
      backend = createWorkspaceBackend('local', this.options);
      effectiveBackend = 'local';
      status = 'degraded';
    }
    const now = new Date().toISOString();
    const meta: WorkspaceMeta = {
      id,
      name: opts.name?.trim() ? opts.name.trim() : id,
      botId: opts.botId ?? '',
      backend: effectiveBackend,
      ...(requestedBackend !== effectiveBackend ? { requestedBackend } : {}),
      dir: path.join(this.rootDir, id),
      filesDir: backend.filesDir(id),
      quota,
      usage: freshWorkspaceUsage(),
      profile: profile.name,
      status,
      ...(degradedReason ? { degradedReason } : {}),
      createdAt: now,
      updatedAt: now,
    };
    const backendFilesDir = backend.filesDir(id);
    const backendOwnerDir = path.dirname(backendFilesDir);
    // A missing workspace.json does not make an existing backend box safe
    // to reuse: it may contain orphaned user files from an interrupted run.
    try {
      assertNoSymlinkComponents(this.rootDir, backendFilesDir, 'workspace files directory');
      assertNoSymlinkComponents(this.rootDir, backendOwnerDir, 'workspace backend directory');
    } catch (err) {
      this.ledger.release(id);
      throw err;
    }
    if (fs.existsSync(backendFilesDir) || fs.existsSync(backendOwnerDir)) {
      this.ledger.release(id);
      throw new Error(`workspace "${id}" or its backend files already exist`);
    }

    try {
      // Keep backend preparation and workspace.json creation in one lifecycle
      // transaction. Cleanup below is allowed only after those pre-checks passed.
      backend.prepare(meta);
      assertNoSymlinkComponents(this.rootDir, meta.dir, 'workspace directory');
      assertNoSymlinkComponents(this.rootDir, backendFilesDir, 'workspace files directory');
      writeMetaFileAtomic(meta);
    } catch (err) {
      try {
        assertNoSymlinkComponents(this.rootDir, backendOwnerDir, 'workspace backend directory');
        fs.rmSync(backendOwnerDir, { recursive: true, force: true });
      } catch {
        // A changed/symlinked path is intentionally left for manual recovery.
      }
      try {
        assertNoSymlinkComponents(this.rootDir, meta.dir, 'workspace directory');
        fs.rmSync(meta.dir, { recursive: true, force: true });
      } catch {
        // Never follow a path that no longer validates below the manager root.
      }
      this.ledger.release(id);
      throw err;
    }
    return this.open(meta);
  }

  /** Mở workspace đã có (đọc meta từ đĩa; backend container mất thì degraded + local). */
  get(id: string): Workspace {
    validateWorkspaceId(id);
    const meta = this.readMeta(id);
    return this.open(meta);
  }

  /** Liệt kê mọi workspace (mới nhất trước). */
  list(): WorkspaceMeta[] {
    return this.listMetas().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Xoá workspace (backend destroy + xoá thư mục meta + giải phóng quota). */
  destroy(id: string): boolean {
    validateWorkspaceId(id);
    let meta: WorkspaceMeta;
    try {
      meta = this.readMeta(id);
    } catch {
      return false;
    }
    // A different manager instance may own an active exec for this same
    // workspace directory. Never delete its files or backend until it settles.
    if (activeExecCountFor(meta) > 0) {
      throw new Error('cannot destroy a workspace while workspace commands are running');
    }
    const backend = this.backendFor(meta);
    try {
      backend.destroy(meta);
    } catch {
      // Backend destroy lỗi (vd container đã mất) — vẫn xoá thư mục.
    }
    fs.rmSync(meta.dir, { recursive: true, force: true });
    this.ledger.release(id);
    return true;
  }

  /** Đổi quota workspace (kiểm tra lại ngân sách còn lại). */
  updateQuota(id: string, quota: WorkspaceQuota): WorkspaceMeta {
    const meta = this.readMeta(id);
    // A live Workspace.exec saves usage and metadata when it settles. A quota
    // update from another manager during that command could be overwritten by
    // the running handle's stale metadata snapshot, so reject until it settles.
    if (activeExecCountFor(meta) > 0) {
      throw new Error('cannot update workspace quota while workspace commands are running');
    }
    const resolved = resolveWorkspaceQuota(quota, this.ledger.hostBudget);
    const problems = validateWorkspaceQuota(resolved);
    if (problems.length > 0) throw new Error(`invalid workspace quota: ${problems.join('; ')}`);
    this.ledger.release(id);
    try {
      this.ledger.allocate(id, resolved);
    } catch (err) {
      this.ledger.allocate(id, meta.quota);
      throw err;
    }
    meta.quota = resolved;
    meta.updatedAt = new Date().toISOString();
    writeMetaFileAtomic(meta);
    return meta;
  }

  /** Trạng thái tổng hợp của workspace (đo đĩa thật). */
  status(id: string): WorkspaceStatusView {
    return this.get(id).status();
  }

  private validateMetaPaths(meta: WorkspaceMeta, expectedId: string): WorkspaceMeta {
    validateWorkspaceId(expectedId);
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
      throw new Error(`workspace metadata must be an object for "${expectedId}"`);
    }
    const isFiniteNumber = (value: unknown): value is number =>
      typeof value === 'number' && Number.isFinite(value);
    const isNonNegativeSafeInteger = (value: unknown): value is number =>
      isFiniteNumber(value) && Number.isSafeInteger(value) && value >= 0;
    const isValidTimestamp = (value: unknown): value is string =>
      typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Date.parse(value));
    // Older persisted workspaces predate the profile field. Preserve the
    // Workspace constructor's documented standard-profile fallback while
    // still rejecting malformed or unknown explicit profile values.
    const profileName: unknown = meta.profile === undefined ? 'standard' : meta.profile;

    if (
      typeof meta.name !== 'string' ||
      typeof meta.botId !== 'string' ||
      typeof profileName !== 'string' ||
      !getBuiltinSandboxProfile(profileName) ||
      !['active', 'degraded', 'stopped', 'destroyed'].includes(meta.status) ||
      !isValidTimestamp(meta.createdAt) ||
      !isValidTimestamp(meta.updatedAt) ||
      (meta.requestedBackend !== undefined &&
        meta.requestedBackend !== 'local' && meta.requestedBackend !== 'container') ||
      (meta.degradedReason !== undefined && typeof meta.degradedReason !== 'string')
    ) {
      throw new Error(`workspace metadata contains invalid lifecycle fields for "${expectedId}"`);
    }

    const quota = meta.quota as unknown as Record<string, unknown> | null;
    const quotaFields = [
      'cpuCores', 'ramBytes', 'diskBytes', 'maxProcesses',
      'maxWriteBytes', 'maxWallMs', 'timeoutMs', 'maxOutputChars',
    ];
    if (
      !quota ||
      typeof quota !== 'object' ||
      Array.isArray(quota) ||
      quotaFields.some((field) => !isFiniteNumber(quota[field])) ||
      !(quota.cpuCores as number > 0) ||
      !Number.isSafeInteger(quota.ramBytes) || (quota.ramBytes as number) <= 0 ||
      !Number.isSafeInteger(quota.diskBytes) || (quota.diskBytes as number) <= 0 ||
      !Number.isSafeInteger(quota.maxProcesses) || (quota.maxProcesses as number) < 0 ||
      !Number.isSafeInteger(quota.maxWriteBytes) || (quota.maxWriteBytes as number) < 0 ||
      !Number.isSafeInteger(quota.maxWallMs) || (quota.maxWallMs as number) < 0 ||
      !Number.isSafeInteger(quota.timeoutMs) || (quota.timeoutMs as number) <= 0 ||
      !Number.isSafeInteger(quota.maxOutputChars) || (quota.maxOutputChars as number) <= 0
    ) {
      throw new Error(`workspace metadata contains invalid quota values for "${expectedId}"`);
    }

    const usage = meta.usage as unknown as Record<string, unknown> | null;
    if (
      !usage ||
      typeof usage !== 'object' ||
      Array.isArray(usage) ||
      !isNonNegativeSafeInteger(usage.diskBytes) ||
      !isNonNegativeSafeInteger(usage.fileCount) ||
      !isNonNegativeSafeInteger(usage.runs) ||
      !isNonNegativeSafeInteger(usage.bytesWritten) ||
      !isNonNegativeSafeInteger(usage.wallMs) ||
      !isValidTimestamp(usage.windowStart)
    ) {
      throw new Error(`workspace metadata contains invalid usage values for "${expectedId}"`);
    }

    if (meta.lastIsolation !== undefined) {
      const isolation = meta.lastIsolation as unknown as Record<string, unknown> | null;
      if (
        !isolation ||
        typeof isolation !== 'object' ||
        Array.isArray(isolation) ||
        !['bwrap', 'unshare', 'sandbox-exec', 'none', 'vm'].includes(isolation.kind as string) ||
        typeof isolation.isolated !== 'boolean' ||
        typeof isolation.detail !== 'string' ||
        (isolation.warning !== undefined && typeof isolation.warning !== 'string')
      ) {
        throw new Error(`workspace metadata contains invalid isolation data for "${expectedId}"`);
      }
    }
    if (
      meta.id !== expectedId ||
      (meta.backend !== 'local' && meta.backend !== 'container')
    ) {
      throw new Error(`workspace metadata identity/backend mismatch for "${expectedId}"`);
    }

    const expectedDir = path.resolve(this.rootDir, expectedId);
    if (path.resolve(meta.dir) !== expectedDir) {
      throw new Error(`workspace metadata dir does not match manager-owned path for "${expectedId}"`);
    }

    const expectedFilesDir = meta.backend === 'container'
      ? path.join(this.rootDir, expectedId, 'files')
      : path.join(this.rootDir, BOXES_REL_DIR, boxIdForWorkspace(expectedId), 'workspace');
    if (path.resolve(meta.filesDir) !== path.resolve(expectedFilesDir)) {
      throw new Error(`workspace metadata filesDir does not match its backend path for "${expectedId}"`);
    }

    assertNoSymlinkComponents(this.rootDir, expectedDir, 'workspace directory');
    assertNoSymlinkComponents(this.rootDir, expectedFilesDir, 'workspace files directory');
    return meta.profile === undefined ? { ...meta, profile: 'standard' } : meta;
  }

  private readMeta(id: string): WorkspaceMeta {
    const metaPath = path.join(this.rootDir, id, WORKSPACE_META_FILE);
    try {
      assertNoSymlinkComponents(this.rootDir, path.join(this.rootDir, id), 'workspace directory');
      return this.validateMetaPaths(readMetaFile(metaPath), id);
    } catch {
      throw new Error(`unknown workspace "${id}" (invalid or missing ${WORKSPACE_META_FILE} under ${this.rootDir})`);
    }
  }

  private listMetas(): WorkspaceMeta[] {
    if (!fs.existsSync(this.rootDir)) return [];
    const out: WorkspaceMeta[] = [];
    for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const metaPath = path.join(this.rootDir, entry.name, WORKSPACE_META_FILE);
      if (!fs.existsSync(metaPath)) continue;
      try {
        assertNoSymlinkComponents(this.rootDir, path.join(this.rootDir, entry.name), 'workspace directory');
        out.push(this.validateMetaPaths(readMetaFile(metaPath), entry.name));
      } catch {
        // Metadata/path sai thì bỏ qua, tuyệt đối không mở path do file điều khiển.
      }
    }
    return out;
  }

  /** Backend cho metadata đã lưu; Local fallback chỉ an toàn nếu filesDir không đổi (được kiểm tra trong open()). */
  private backendFor(meta: WorkspaceMeta): WorkspaceBackend {
    const backend = createWorkspaceBackend(meta.backend, this.options);
    if (backend.available) return backend;
    return createWorkspaceBackend('local', this.options);
  }

  private open(meta: WorkspaceMeta): Workspace {
    const backend = this.backendFor(meta);
    // A previously-created container workspace stores its files in the
    // container bind-mount directory. The Local backend uses BotBox's own
    // workspace directory. Never open one metadata record against two
    // different trees when the container runtime has disappeared.
    const fellBack = backend.kind !== meta.backend;
    if (fellBack && path.resolve(meta.filesDir) !== path.resolve(backend.filesDir(meta.id))) {
      throw new Error(
        `workspace "${meta.id}" cannot safely fall back from ${meta.backend} to ${backend.kind}: ` +
        'the persisted files directory differs from the local execution directory; restore the container runtime or migrate the workspace data first.',
      );
    }
    // A fallback is safe only when the persisted and execution paths are identical.
    // New workspaces without a container runtime choose Local during create();
    // reopening an existing Container workspace requires its runtime or migration.
    // Mark a compatible fallback degraded rather than claiming the requested backend.
    const openMeta: WorkspaceMeta = {
      ...meta,
      backend: backend.kind,
      ...(fellBack && meta.status === 'active'
        ? { status: 'degraded' as const, degradedReason: `container backend "${meta.backend}" is unavailable on this machine — running on local backend` }
        : {}),
    };
    return new Workspace(openMeta, backend, {
      profileName: this.options.profile,
      maxSnapshots: this.options.maxSnapshots,
      audit: this.audit,
      saveMeta: (next) => writeMetaFileAtomic(next),
    });
  }
}
